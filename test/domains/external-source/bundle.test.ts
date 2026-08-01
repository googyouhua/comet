import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

vi.mock('child_process', () => ({ execFileSync: vi.fn() }));
const mockedExecFileSync = vi.mocked(execFileSync);

describe('external-source bundle', () => {
  let tmpDir: string;
  beforeEach(() => {
    vi.resetAllMocks();
    vi.resetModules();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'comet-offline-bundle-'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('builds a manifest with version, components, sources, and checksums', async () => {
    const { buildOfflineManifest, parseOfflineManifest } =
      await import('../../../domains/external-source/bundle.js');
    const manifest = buildOfflineManifest({
      packageVersion: '0.4.0-beta.11',
      components: ['openspec', 'superpowers'],
      sources: { openspec: 'https://registry.npmjs.org', superpowers: 'commit-abc' },
    });
    expect(manifest.format).toBe('comet.offline.v1');
    expect(manifest.components).toEqual(['openspec', 'superpowers']);
    expect(manifest.builtAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u);
    expect(parseOfflineManifest(JSON.stringify(manifest))).toEqual(manifest);
  });

  it('rejects a manifest with an unknown format', async () => {
    const { validateOfflineManifest } = await import('../../../domains/external-source/bundle.js');
    expect(() => validateOfflineManifest({ format: 'wrong' } as never)).toThrow(/format/i);
  });

  it('creates an offline bundle and extracts it back', async () => {
    const { createOfflineBundle, extractOfflineBundle } =
      await import('../../../domains/external-source/bundle.js');
    const outDir = path.join(tmpDir, 'out');
    mockedExecFileSync.mockImplementation((command, args) => {
      if (command === 'npm' && Array.isArray(args) && args[0] === 'pack') {
        const dest = args[args.indexOf('--pack-destination') + 1] as string;
        fs.mkdirSync(dest, { recursive: true });
        fs.writeFileSync(path.join(dest, 'openspec-1.5.0.tgz'), 'opaque');
        return Buffer.from('openspec-1.5.0.tgz');
      }
      if (command === 'git') {
        const clonePath = args[
          args.indexOf('--') === -1 ? args.length - 1 : args.length - 1
        ] as string;
        fs.mkdirSync(path.join(clonePath, '.claude', 'skills', 'test-driven-development'), {
          recursive: true,
        });
        fs.writeFileSync(
          path.join(clonePath, '.claude', 'skills', 'test-driven-development', 'SKILL.md'),
          '# TDD\n',
        );
        return Buffer.from('fake-clone');
      }
      return Buffer.from('');
    });
    const result = await createOfflineBundle(outDir, {
      components: ['openspec', 'superpowers'],
      version: '0.4.0-beta.11',
    });
    expect(fs.existsSync(result.path)).toBe(true);
    expect(path.basename(result.path)).toBe('comet-offline-0.4.0-beta.11.tar.gz');
    expect(result.manifest.components).toContain('openspec');

    const dest = path.join(tmpDir, 'extracted');
    const extracted = await extractOfflineBundle(result.path, dest);
    expect(fs.readFileSync(path.join(extracted.root, 'manifest.json'), 'utf8')).toContain(
      'comet.offline.v1',
    );
    expect(
      fs.readFileSync(path.join(extracted.root, 'openspec', 'openspec-1.5.0.tgz'), 'utf8'),
    ).toBe('opaque');
    expect(
      fs.readFileSync(
        path.join(
          extracted.root,
          'superpowers',
          '.claude',
          'skills',
          'test-driven-development',
          'SKILL.md',
        ),
        'utf8',
      ),
    ).toBe('# TDD\n');
  });

  it('honors --components filtering', async () => {
    const { createOfflineBundle } = await import('../../../domains/external-source/bundle.js');
    mockedExecFileSync.mockImplementation((command, args) => {
      if (command === 'npm' && Array.isArray(args) && args[0] === 'pack') {
        const dest = args[args.indexOf('--pack-destination') + 1] as string;
        fs.mkdirSync(dest, { recursive: true });
        fs.writeFileSync(path.join(dest, 'openspec-1.5.0.tgz'), 'opaque');
        return Buffer.from('openspec-1.5.0.tgz');
      }
      return Buffer.from('');
    });
    const result = await createOfflineBundle(path.join(tmpDir, 'out2'), {
      components: ['openspec'],
      version: '0.4.0-beta.11',
    });
    expect(result.manifest.components).toEqual(['openspec']);
    expect(mockedExecFileSync).not.toHaveBeenCalledWith(
      expect.stringContaining('git'),
      expect.anything(),
    );
  });
});
