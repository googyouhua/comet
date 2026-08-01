import fs from 'fs';
import path from 'path';
import { readSourcesYaml, inferMirrorSubdirs } from './sources-yaml.js';
import type {
  ExternalDependencyId,
  ExternalSourceValue,
  ResolvedExternalSource,
  SourceFormKind,
} from './types.js';
import { ExternalSourceError } from './types.js';

const DEP_IDS: ExternalDependencyId[] = ['openspec', 'superpowers', 'codegraph'];

function isGitUrl(value: string): boolean {
  if (/^https?:\/\//u.test(value) || /^ssh:\/\//u.test(value)) return true;
  if (/\.git$/u.test(value)) return true;
  // scp-like syntax: [user@]host:path/to/repo — path must contain a slash
  return /^(?:[^@\s]+@)?[A-Za-z0-9._-]+:.+\/.+$/u.test(value);
}

export function classifySource(input: string): SourceFormKind {
  if (/\.(?:tar\.gz|tgz)$/iu.test(input)) return 'offline-package';
  if (/\.(?:ya?ml|json)$/iu.test(input)) return 'manifest';
  const stat = fs.existsSync(input) ? fs.statSync(input) : null;
  if (stat?.isDirectory()) return 'mirror-root';
  throw new ExternalSourceError(
    `Unrecognized --source "${input}": expected a mirror root directory, a .yaml/.yml/.json manifest, or a .tar.gz offline package`,
  );
}

export function parseSourceValue(value: string): ExternalSourceValue {
  const trimmed = value.trim();
  if (trimmed.startsWith('npm://')) {
    return { kind: 'npm-registry', registryUrl: trimmed };
  }
  if (trimmed.startsWith('file://')) {
    const rawPath = trimmed.slice('file://'.length);
    return { kind: 'local', path: path.resolve(rawPath) };
  }
  if (fs.existsSync(trimmed)) {
    return { kind: 'local', path: path.resolve(trimmed) };
  }
  // Absolute POSIX paths are unambiguous local paths even when the target does
  // not exist yet (e.g. a mirror path declared in sources.yaml on another host).
  if (trimmed.startsWith('/')) {
    return { kind: 'local', path: path.resolve(trimmed) };
  }
  if (isGitUrl(trimmed)) {
    return { kind: 'git', url: trimmed };
  }
  throw new ExternalSourceError(
    `Unrecognized source value "${trimmed}": expected npm://registry, file://path, an existing local path, or a git URL`,
  );
}

function parseSourcesRecord(
  raw: Record<string, unknown>,
): Partial<Record<ExternalDependencyId, ExternalSourceValue>> {
  const result: Partial<Record<ExternalDependencyId, ExternalSourceValue>> = {};
  for (const dep of DEP_IDS) {
    const value = raw[dep];
    if (typeof value !== 'string') continue;
    result[dep] = parseSourceValue(value);
  }
  return result;
}

export async function resolveExternalSource(
  source: string,
  options?: { strict?: boolean },
): Promise<ResolvedExternalSource> {
  const form = classifySource(source);
  if (form === 'manifest') {
    const text = await fs.promises.readFile(source, 'utf8');
    const { parseSourcesYaml } = await import('./sources-yaml.js');
    const doc = parseSourcesYaml(text);
    const sources = parseSourcesRecord(doc.sources);
    if (options?.strict && Object.keys(sources).length === 0) {
      throw new ExternalSourceError(`Offline manifest "${source}" declares no dependency sources`);
    }
    return { form, root: path.resolve(source), sources };
  }
  const root = path.resolve(source);
  if (form === 'offline-package') {
    return { form, root, sources: {} }; // 解包由 Task 5 提供 extractOfflineBundle；parse 仅标记形态
  }
  const document = await readSourcesYaml(root);
  const explicit = document ? parseSourcesRecord(document.sources) : {};
  const inferred = await inferMirrorSubdirs(root);
  const sources: Partial<Record<ExternalDependencyId, ExternalSourceValue>> = {};
  for (const dep of DEP_IDS) {
    const dir = inferred[dep];
    if (typeof dir === 'string') sources[dep] = { kind: 'local', path: dir };
  }
  for (const dep of DEP_IDS) {
    if (explicit[dep]) sources[dep] = explicit[dep];
  }
  if (options?.strict && Object.keys(sources).length === 0) {
    throw new ExternalSourceError(
      `Mirror root "${root}" declares no sources: add sources.yaml or place openspec/, superpowers/, codegraph/ subdirectories`,
    );
  }
  return { form, root, sources };
}

export function resolveDependencySource(
  dep: ExternalDependencyId,
  resolved: ResolvedExternalSource,
  options: { offline: boolean },
): ExternalSourceValue | null {
  const value = resolved.sources[dep] ?? null;
  if (!value && options.offline) {
    throw new ExternalSourceError(
      `No offline source declared for dependency "${dep}"; declare it in sources.yaml or provide the matching mirror subdirectory`,
    );
  }
  return value;
}
