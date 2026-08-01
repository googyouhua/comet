import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync } from 'child_process';
import crypto from 'crypto';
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
        const first = args[0] as string;
        if (first === 'clone') {
          const clonePath = args[args.length - 1] as string;
          fs.mkdirSync(path.join(clonePath, '.claude', 'skills', 'test-driven-development'), {
            recursive: true,
          });
          fs.writeFileSync(
            path.join(clonePath, '.claude', 'skills', 'test-driven-development', 'SKILL.md'),
            '# TDD\n',
          );
          return Buffer.from('fake-clone');
        }
        if (first === '-C' && args.includes('rev-parse')) {
          return Buffer.from('fake-commit');
        }
        return Buffer.from('');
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

  it('rejects an offline package whose file checksums do not match', async () => {
    const { extractOfflineBundle, buildOfflineManifest } =
      await import('../../../domains/external-source/bundle.js');
    const { createTarGzFromDir } = await import('../../../domains/external-source/tar.js');
    const pkgDir = path.join(tmpDir, 'pkg-tampered');
    fs.mkdirSync(path.join(pkgDir, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'openspec', 'openspec-1.5.0.tgz'), 'opaque');
    const manifest = buildOfflineManifest({
      packageVersion: '0.4.0-beta.11',
      components: ['openspec'],
      sources: { openspec: 'https://registry.npmjs.org' },
    });
    manifest.checksums = {
      'openspec/openspec-1.5.0.tgz': crypto.createHash('sha256').update('opaque').digest('hex'),
    };
    fs.writeFileSync(path.join(pkgDir, 'manifest.json'), JSON.stringify(manifest));

    fs.writeFileSync(path.join(pkgDir, 'openspec', 'openspec-1.5.0.tgz'), 'tampered');
    const archivePath = path.join(tmpDir, 'tampered.tar.gz');
    fs.writeFileSync(archivePath, await createTarGzFromDir(pkgDir));

    await expect(
      extractOfflineBundle(archivePath, path.join(tmpDir, 'extracted-tampered')),
    ).rejects.toMatchObject({
      name: 'ExternalSourceError',
      message: expect.stringMatching(/checksum mismatch/i),
    });
  });

  it('extracts an offline package without checksums (backward compatible)', async () => {
    const { extractOfflineBundle, buildOfflineManifest } =
      await import('../../../domains/external-source/bundle.js');
    const { createTarGzFromDir } = await import('../../../domains/external-source/tar.js');
    const pkgDir = path.join(tmpDir, 'pkg-no-checksums');
    fs.mkdirSync(path.join(pkgDir, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'openspec', 'openspec-1.5.0.tgz'), 'opaque');
    const manifest = buildOfflineManifest({
      packageVersion: '0.4.0-beta.11',
      components: ['openspec'],
      sources: { openspec: 'https://registry.npmjs.org' },
    });
    fs.writeFileSync(path.join(pkgDir, 'manifest.json'), JSON.stringify(manifest));
    const archivePath = path.join(tmpDir, 'no-checksums.tar.gz');
    fs.writeFileSync(archivePath, await createTarGzFromDir(pkgDir));

    const extracted = await extractOfflineBundle(
      archivePath,
      path.join(tmpDir, 'extracted-no-checksums'),
    );
    expect(
      fs.readFileSync(path.join(extracted.root, 'openspec', 'openspec-1.5.0.tgz'), 'utf8'),
    ).toBe('opaque');
  });

  it('rejects an offline package with a missing component directory', async () => {
    const { extractOfflineBundle, buildOfflineManifest } =
      await import('../../../domains/external-source/bundle.js');
    const { createTarGzFromDir } = await import('../../../domains/external-source/tar.js');
    const pkgDir = path.join(tmpDir, 'pkg-missing-dir');
    fs.mkdirSync(pkgDir, { recursive: true });
    const manifest = buildOfflineManifest({
      packageVersion: '0.4.0-beta.11',
      components: ['superpowers'],
      sources: { superpowers: 'commit-abc' },
    });
    fs.writeFileSync(path.join(pkgDir, 'manifest.json'), JSON.stringify(manifest));
    const archivePath = path.join(tmpDir, 'missing-dir.tar.gz');
    fs.writeFileSync(archivePath, await createTarGzFromDir(pkgDir));

    await expect(
      extractOfflineBundle(archivePath, path.join(tmpDir, 'extracted-missing')),
    ).rejects.toMatchObject({
      name: 'ExternalSourceError',
      message: expect.stringMatching(/missing component directory "superpowers"/u),
    });
  });

  it('includes the comet component when --components comet is requested', async () => {
    const { createOfflineBundle, extractOfflineBundle } =
      await import('../../../domains/external-source/bundle.js');
    mockedExecFileSync.mockImplementation((command, args) => {
      if (command === 'npm' && Array.isArray(args) && args[0] === 'pack') {
        const spec = args[1] as string;
        const dest = args[args.indexOf('--pack-destination') + 1] as string;
        fs.mkdirSync(dest, { recursive: true });
        const isLocalRoot = !spec.startsWith('@') && !spec.includes('://');
        const fileName = isLocalRoot
          ? 'rpamis-comet-0.4.0-beta.11.tgz'
          : spec.includes('openspec')
            ? 'openspec-1.5.0.tgz'
            : 'codegraph-2.0.0.tgz';
        fs.writeFileSync(path.join(dest, fileName), 'opaque');
        return Buffer.from(fileName);
      }
      return Buffer.from('');
    });
    const result = await createOfflineBundle(path.join(tmpDir, 'out-comet'), {
      components: ['comet'],
      version: '0.4.0-beta.11',
    });
    expect(result.manifest.components).toEqual(['comet']);
    expect(result.manifest.sources.comet).toBe('@rpamis/comet');
    const extracted = await extractOfflineBundle(result.path, path.join(tmpDir, 'extracted-comet'));
    expect(
      fs.readFileSync(path.join(extracted.root, 'comet', 'rpamis-comet-0.4.0-beta.11.tgz'), 'utf8'),
    ).toBe('opaque');
  });

  it('includes all four components by default when --components is omitted', async () => {
    const { createOfflineBundle } = await import('../../../domains/external-source/bundle.js');
    mockedExecFileSync.mockImplementation((command, args) => {
      if (command === 'npm' && Array.isArray(args) && args[0] === 'pack') {
        const spec = args[1] as string;
        const dest = args[args.indexOf('--pack-destination') + 1] as string;
        fs.mkdirSync(dest, { recursive: true });
        const isLocalRoot = !spec.startsWith('@') && !spec.includes('://');
        const fileName = isLocalRoot
          ? 'rpamis-comet-0.4.0-beta.11.tgz'
          : spec.includes('openspec')
            ? 'openspec-1.5.0.tgz'
            : 'codegraph-2.0.0.tgz';
        fs.writeFileSync(path.join(dest, fileName), 'opaque');
        return Buffer.from(fileName);
      }
      if (command === 'git' && args[0] === 'clone') {
        const clonePath = args[args.length - 1] as string;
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
    const result = await createOfflineBundle(path.join(tmpDir, 'out-default'), {
      version: '0.4.0-beta.11',
    });
    expect(result.manifest.components).toEqual(['comet', 'openspec', 'superpowers', 'codegraph']);
  });

  it('rejects an unknown component and lists valid names including comet', async () => {
    const { createOfflineBundle } = await import('../../../domains/external-source/bundle.js');
    await expect(
      createOfflineBundle(path.join(tmpDir, 'out-bogus'), {
        components: ['bogus' as never],
        version: '0.4.0-beta.11',
      }),
    ).rejects.toThrow(
      /Unknown offline component\(s\): bogus\. Valid components: comet, openspec, superpowers, codegraph/u,
    );
  });
});
