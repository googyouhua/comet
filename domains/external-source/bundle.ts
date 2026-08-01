import { execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { getCurrentVersion } from '../../platform/version/version.js';
import { createTarGzFromDir, extractTarGz, isTarGz } from './tar.js';
import { ExternalSourceError } from './types.js';

export const OFFLINE_COMPONENTS = ['comet', 'openspec', 'superpowers', 'codegraph'] as const;
export type OfflineComponent = (typeof OFFLINE_COMPONENTS)[number];

export type OfflineManifest = {
  format: 'comet.offline.v1';
  packageVersion: string;
  components: OfflineComponent[];
  sources: Partial<Record<OfflineComponent, string>>;
  builtAt: string;
  checksums?: Record<string, string>;
};

const OPEN_SPEC_PACKAGE = '@fission-ai/openspec@latest';
const CODEGRAPH_PACKAGE = '@colbymchenry/codegraph@latest';
const SUPERPOWERS_REPO = 'https://github.com/obra/superpowers.git';
const PACKAGE_NAME = '@rpamis/comet';

function getNpmExecutable(): string {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

function getProjectRoot(): string {
  let current = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = path.join(current, 'package.json');
    if (fs.existsSync(candidate)) {
      const pkg = JSON.parse(fs.readFileSync(candidate, 'utf8')) as { name?: string };
      if (pkg.name === PACKAGE_NAME) return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new ExternalSourceError(
    'Unable to locate the Comet package root (no "@rpamis/comet" package.json found)',
  );
}

export function buildOfflineManifest(options: {
  packageVersion: string;
  components: OfflineComponent[];
  sources: Partial<Record<OfflineComponent, string>>;
  builtAt?: string;
}): OfflineManifest {
  return {
    format: 'comet.offline.v1',
    packageVersion: options.packageVersion,
    components: [...options.components],
    sources: { ...options.sources },
    builtAt: options.builtAt ?? new Date().toISOString(),
  };
}

export function parseOfflineManifest(text: string): OfflineManifest {
  const value = JSON.parse(text) as OfflineManifest;
  validateOfflineManifest(value);
  return value;
}

export function validateOfflineManifest(manifest: OfflineManifest): void {
  if (manifest.format !== 'comet.offline.v1') {
    throw new ExternalSourceError(
      `Unsupported offline package format "${(manifest as { format?: unknown }).format}"`,
    );
  }
  if (!Array.isArray(manifest.components)) {
    throw new ExternalSourceError('Offline manifest has no components array');
  }
  for (const component of manifest.components) {
    if (!(OFFLINE_COMPONENTS as readonly string[]).includes(component)) {
      throw new ExternalSourceError(`Offline manifest lists unknown component "${component}"`);
    }
  }
}

function computeChecksums(root: string): Record<string, string> {
  const checksums: Record<string, string> = {};
  const walk = (relative: string): void => {
    const abs = path.join(root, relative);
    for (const dirent of fs.readdirSync(abs, { withFileTypes: true })) {
      const entryRelative = relative ? `${relative}/${dirent.name}` : dirent.name;
      if (dirent.isDirectory()) {
        walk(entryRelative);
      } else if (dirent.isFile()) {
        const data = fs.readFileSync(path.join(abs, dirent.name));
        checksums[entryRelative] = crypto.createHash('sha256').update(data).digest('hex');
      }
    }
  };
  walk('');
  return checksums;
}

async function stageNpmTarball(
  packageSpec: string,
  stagingDir: string,
  ignoreScripts = false,
): Promise<void> {
  fs.mkdirSync(stagingDir, { recursive: true });
  const args = ['pack', packageSpec];
  if (ignoreScripts) args.push('--ignore-scripts');
  args.push('--pack-destination', stagingDir);
  execFileSync(getNpmExecutable(), args, {
    cwd: os.tmpdir(),
    stdio: 'inherit',
    timeout: 300_000,
    shell: process.platform === 'win32',
  });
}

async function stageSuperpowers(stagingDir: string): Promise<string> {
  const cloneDir = path.join(os.tmpdir(), `comet-sp-clone-${process.pid}`);
  fs.rmSync(cloneDir, { recursive: true, force: true });
  try {
    execFileSync('git', ['clone', '--depth', '1', SUPERPOWERS_REPO, cloneDir], {
      stdio: 'inherit',
      timeout: 300_000,
      shell: process.platform === 'win32',
    });
    const commit = String(
      execFileSync('git', ['-C', cloneDir, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        shell: process.platform === 'win32',
      }),
    ).trim();
    fs.mkdirSync(stagingDir, { recursive: true });
    for (const entry of fs.readdirSync(cloneDir, { withFileTypes: true })) {
      if (entry.name === '.git') continue;
      fs.cpSync(path.join(cloneDir, entry.name), path.join(stagingDir, entry.name), {
        recursive: true,
        force: true,
        dereference: true,
      });
    }
    return commit;
  } finally {
    fs.rmSync(cloneDir, { recursive: true, force: true });
  }
}

export async function createOfflineBundle(
  outDir: string,
  options: { components?: OfflineComponent[]; version?: string },
): Promise<{ path: string; manifest: OfflineManifest }> {
  const version = options.version ?? getCurrentVersion();
  const components = options.components ?? [...OFFLINE_COMPONENTS];
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'comet-offline-pkg-'));
  const sources: Partial<Record<OfflineComponent, string>> = {};
  try {
    for (const component of components) {
      if (!(OFFLINE_COMPONENTS as readonly string[]).includes(component)) {
        throw new ExternalSourceError(
          `Unknown offline component(s): ${component}. Valid components: ${OFFLINE_COMPONENTS.join(', ')}`,
        );
      }
      if (component === 'openspec') {
        await stageNpmTarball(OPEN_SPEC_PACKAGE, path.join(staging, 'openspec'));
        sources.openspec = OPEN_SPEC_PACKAGE;
      } else if (component === 'codegraph') {
        await stageNpmTarball(CODEGRAPH_PACKAGE, path.join(staging, 'codegraph'));
        sources.codegraph = CODEGRAPH_PACKAGE;
      } else if (component === 'comet') {
        await stageNpmTarball(getProjectRoot(), path.join(staging, 'comet'), true);
        sources.comet = '@rpamis/comet';
      } else {
        sources.superpowers = await stageSuperpowers(path.join(staging, 'superpowers'));
      }
    }
    const manifest = buildOfflineManifest({
      packageVersion: version,
      components,
      sources,
    });
    manifest.checksums = computeChecksums(staging);
    fs.writeFileSync(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

    fs.mkdirSync(outDir, { recursive: true });
    const archive = await createTarGzFromDir(staging);
    const resultPath = path.join(outDir, `comet-offline-${version}.tar.gz`);
    fs.writeFileSync(resultPath, archive);
    return { path: resultPath, manifest };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

export async function extractOfflineBundle(
  source: string,
  destDir: string,
): Promise<{ root: string; manifest: OfflineManifest }> {
  const data = await fs.promises.readFile(source);
  if (!isTarGz(data)) {
    throw new ExternalSourceError(`"${source}" is not a valid .tar.gz offline package`);
  }
  fs.mkdirSync(destDir, { recursive: true });
  const written = await extractTarGz(data, destDir);
  const manifestPath = path.join(destDir, 'manifest.json');
  if (!written.includes('manifest.json') && !fs.existsSync(manifestPath)) {
    throw new ExternalSourceError(`Offline package "${source}" has no manifest.json`);
  }
  const manifest = parseOfflineManifest(await fs.promises.readFile(manifestPath, 'utf8'));
  for (const component of manifest.components) {
    const componentDir = path.join(destDir, component);
    if (!fs.existsSync(componentDir) || !fs.statSync(componentDir).isDirectory()) {
      throw new ExternalSourceError(
        `Offline package "${source}" is missing component directory "${component}"`,
      );
    }
  }
  if (manifest.checksums) {
    for (const [relative, expected] of Object.entries(manifest.checksums)) {
      const filePath = path.join(destDir, relative);
      let actual: string;
      try {
        actual = crypto
          .createHash('sha256')
          .update(await fs.promises.readFile(filePath))
          .digest('hex');
      } catch {
        throw new ExternalSourceError(
          `Offline package "${source}" checksum mismatch for "${relative}": file is missing`,
        );
      }
      if (actual !== expected) {
        throw new ExternalSourceError(
          `Offline package "${source}" checksum mismatch for "${relative}"`,
        );
      }
    }
  }
  return { root: destDir, manifest };
}
