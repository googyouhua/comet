import fs from 'fs';
import os from 'os';
import path from 'path';
import { classifySource } from './parse.js';
import { readSourcesYaml, inferMirrorSubdirs } from './sources-yaml.js';
import type { SourcesYamlDocument } from './sources-yaml.js';
import { isTarGz } from './tar.js';
import type { ExternalDependencyId, SourceFormKind } from './types.js';

export type OfflineSourceDiagnostic = {
  form: SourceFormKind;
  status: 'ok' | 'warn' | 'error';
  messages: string[];
  staleDays?: number;
};

const STALE_DAYS = 30;
const DEP_IDS: ExternalDependencyId[] = ['openspec', 'superpowers', 'codegraph'];

async function sourceExists(value: string): Promise<boolean> {
  if (value.startsWith('npm://')) return true;
  const p = value.startsWith('file://') ? path.resolve(value.slice('file://'.length)) : value;
  try {
    await fs.promises.stat(p);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return false;
  }
}

function staleFrom(isoDate: string): number | undefined {
  const parsed = Date.parse(isoDate);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.floor((Date.now() - parsed) / 86_400_000);
}

async function diagnoseOfflinePackage(source: string): Promise<OfflineSourceDiagnostic> {
  if (!fs.existsSync(source)) {
    return {
      form: 'offline-package',
      status: 'error',
      messages: [`Offline package "${source}" does not exist`],
    };
  }
  const data = await fs.promises.readFile(source);
  if (!isTarGz(data)) {
    return {
      form: 'offline-package',
      status: 'error',
      messages: [`"${source}" is not a valid .tar.gz offline package`],
    };
  }
  const messages: string[] = ['valid .tar.gz offline package'];
  const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'comet-external-diag-extract-'));
  try {
    const { extractOfflineBundle } = await import('./bundle.js');
    const extracted = await extractOfflineBundle(source, extractDir);
    const staleDays = staleFrom(extracted.manifest.builtAt);
    if (typeof staleDays === 'number' && staleDays > STALE_DAYS) {
      messages.push(
        `offline package is ${staleDays} days old (built ${extracted.manifest.builtAt})`,
      );
      return { form: 'offline-package', status: 'warn', messages, staleDays };
    }
    return { form: 'offline-package', status: 'ok', messages, staleDays };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { form: 'offline-package', status: 'error', messages: [message] };
  } finally {
    fs.rmSync(extractDir, { recursive: true, force: true });
  }
}

async function diagnoseManifest(source: string): Promise<OfflineSourceDiagnostic> {
  if (!fs.existsSync(source)) {
    return { form: 'manifest', status: 'error', messages: [`Manifest "${source}" does not exist`] };
  }
  const text = await fs.promises.readFile(source, 'utf8');
  const { parseSourcesYaml } = await import('./sources-yaml.js');
  let doc: SourcesYamlDocument;
  try {
    doc = parseSourcesYaml(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      form: 'manifest',
      status: 'error',
      messages: [`manifest "${source}" is not parseable: ${message}`],
    };
  }
  const messages: string[] = [];
  for (const dep of DEP_IDS) {
    const value = doc.sources[dep];
    if (typeof value !== 'string') continue;
    if (!(await sourceExists(value))) {
      messages.push(`${dep} source "${value}" does not exist`);
    }
  }
  return {
    form: 'manifest',
    status: messages.length > 0 ? 'error' : 'ok',
    messages: messages.length > 0 ? messages : ['manifest parses; all declared sources exist'],
  };
}

export async function diagnoseOfflineSource(source: string): Promise<OfflineSourceDiagnostic> {
  let form: SourceFormKind;
  try {
    form = classifySource(source);
  } catch {
    return {
      form: 'mirror-root',
      status: 'error',
      messages: [`"${source}" does not exist or is not a valid source`],
    };
  }
  if (form === 'offline-package') return diagnoseOfflinePackage(source);
  if (form === 'manifest') return diagnoseManifest(source);
  const root = path.resolve(source);
  const messages: string[] = [];
  let document: SourcesYamlDocument | null;
  try {
    document = await readSourcesYaml(root);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      form,
      status: 'error',
      messages: [`sources.yaml in "${root}" is not parseable: ${message}`],
    };
  }
  const declared = document ? document.sources : {};
  for (const dep of DEP_IDS) {
    const value = declared[dep];
    if (typeof value === 'string' && !(await sourceExists(value))) {
      messages.push(`${dep} source "${value}" does not exist`);
    }
  }
  const inferred = await inferMirrorSubdirs(root);
  const known = Object.keys(declared).length + Object.keys(inferred).length;
  if (known === 0) {
    messages.push(
      'no sources.yaml and no openspec/, superpowers/, codegraph/ subdirectories found',
    );
  }
  return {
    form,
    status: messages.length > 0 ? 'error' : 'ok',
    messages: messages.length > 0 ? messages : ['mirror root present with usable sources'],
  };
}
