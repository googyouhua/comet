import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

describe('external-source diagnose', () => {
  let tmpDir: string;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'comet-external-diag-'));
  });
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('reports error when the source path does not exist', async () => {
    const { diagnoseOfflineSource } = await import('../../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(path.join(tmpDir, 'missing'));
    expect(result.status).toBe('error');
    expect(result.messages.join(' ')).toMatch(/does not exist/i);
  });

  it('reports a healthy mirror root', async () => {
    fs.mkdirSync(path.join(tmpDir, 'openspec'));
    fs.writeFileSync(
      path.join(tmpDir, 'sources.yaml'),
      'sources:\n  codegraph: npm://reg.example\n',
    );
    const { diagnoseOfflineSource } = await import('../../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(tmpDir);
    expect(result.status).toBe('ok');
  });

  it('flags a declared source whose path is missing', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'sources.yaml'),
      'sources:\n  superpowers: /definitely/not/here\n',
    );
    const { diagnoseOfflineSource } = await import('../../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(tmpDir);
    expect(result.status).toBe('error');
    expect(result.messages.join(' ')).toMatch(/superpowers/i);
  });

  it('reports ok for a manifest whose declared sources all exist', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'manifest.yaml'),
      'sources:\n  codegraph: npm://reg.example\n',
    );
    const { diagnoseOfflineSource } = await import('../../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(path.join(tmpDir, 'manifest.yaml'));
    expect(result.form).toBe('manifest');
    expect(result.status).toBe('ok');
  });

  it('flags a manifest declaring a source whose path is missing', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'manifest.yaml'),
      'sources:\n  superpowers: /definitely/not/here\n',
    );
    const { diagnoseOfflineSource } = await import('../../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(path.join(tmpDir, 'manifest.yaml'));
    expect(result.form).toBe('manifest');
    expect(result.status).toBe('error');
    expect(result.messages.join(' ')).toMatch(/superpowers/i);
  });

  it('reports error instead of rejecting on a malformed YAML manifest', async () => {
    fs.writeFileSync(path.join(tmpDir, 'manifest.yaml'), 'sources:\n  codegraph: [unclosed\n');
    const { diagnoseOfflineSource } = await import('../../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(path.join(tmpDir, 'manifest.yaml'));
    expect(result.form).toBe('manifest');
    expect(result.status).toBe('error');
  });

  it('reports error instead of rejecting on a malformed mirror-root sources.yaml', async () => {
    const root = path.join(tmpDir, 'mirror');
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(root, 'sources.yaml'), 'sources:\n  codegraph: [unclosed\n');
    const { diagnoseOfflineSource } = await import('../../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(root);
    expect(result.form).toBe('mirror-root');
    expect(result.status).toBe('error');
  });

  it('reports ok for a valid offline package with a fresh builtAt', async () => {
    const { buildOfflineManifest } = await import('../../../domains/external-source/bundle.js');
    const { createTarGzFromDir } = await import('../../../domains/external-source/tar.js');
    const pkgDir = path.join(tmpDir, 'pkg');
    fs.mkdirSync(path.join(pkgDir, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'openspec', 'openspec-1.5.0.tgz'), 'opaque');
    const manifest = buildOfflineManifest({
      packageVersion: '0.4.0-beta.11',
      components: ['openspec'],
      sources: { openspec: 'https://registry.npmjs.org' },
    });
    fs.writeFileSync(path.join(pkgDir, 'manifest.json'), JSON.stringify(manifest));
    const archivePath = path.join(tmpDir, 'offline.tar.gz');
    fs.writeFileSync(archivePath, await createTarGzFromDir(pkgDir));

    const { diagnoseOfflineSource } = await import('../../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(archivePath);
    expect(result.form).toBe('offline-package');
    expect(result.status).toBe('ok');
  });

  it('warns when the offline package builtAt is older than 30 days', async () => {
    const { buildOfflineManifest } = await import('../../../domains/external-source/bundle.js');
    const { createTarGzFromDir } = await import('../../../domains/external-source/tar.js');
    const pkgDir = path.join(tmpDir, 'stale-pkg');
    fs.mkdirSync(path.join(pkgDir, 'openspec'), { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'openspec', 'openspec-1.5.0.tgz'), 'opaque');
    const manifest = buildOfflineManifest({
      packageVersion: '0.4.0-beta.11',
      components: ['openspec'],
      sources: { openspec: 'https://registry.npmjs.org' },
      builtAt: new Date(Date.now() - 60 * 86_400_000).toISOString(),
    });
    fs.writeFileSync(path.join(pkgDir, 'manifest.json'), JSON.stringify(manifest));
    const archivePath = path.join(tmpDir, 'stale.tar.gz');
    fs.writeFileSync(archivePath, await createTarGzFromDir(pkgDir));

    const { diagnoseOfflineSource } = await import('../../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(archivePath);
    expect(result.status).toBe('warn');
    expect(result.staleDays).toBeGreaterThan(30);
    expect(result.messages.join(' ')).toMatch(/day/iu);
  });

  it('flags an offline package that is not gzip-compressed', async () => {
    const archivePath = path.join(tmpDir, 'not-gzip.tar.gz');
    fs.writeFileSync(archivePath, 'not really gzip');
    const { diagnoseOfflineSource } = await import('../../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(archivePath);
    expect(result.status).toBe('error');
    expect(result.messages.join(' ')).toMatch(/not a valid .tar.gz/u);
  });

  it('reports a missing component directory inside a valid offline package', async () => {
    const { buildOfflineManifest } = await import('../../../domains/external-source/bundle.js');
    const { createTarGzFromDir } = await import('../../../domains/external-source/tar.js');
    const pkgDir = path.join(tmpDir, 'missing-dir-pkg');
    fs.mkdirSync(pkgDir, { recursive: true });
    const manifest = buildOfflineManifest({
      packageVersion: '0.4.0-beta.11',
      components: ['superpowers'],
      sources: { superpowers: 'commit-abc' },
    });
    fs.writeFileSync(path.join(pkgDir, 'manifest.json'), JSON.stringify(manifest));
    const archivePath = path.join(tmpDir, 'missing-dir.tar.gz');
    fs.writeFileSync(archivePath, await createTarGzFromDir(pkgDir));

    const { diagnoseOfflineSource } = await import('../../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(archivePath);
    expect(result.status).toBe('error');
    expect(result.messages.join(' ')).toMatch(/missing component directory/u);
  });
});
