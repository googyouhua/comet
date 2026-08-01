import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

describe('external-source parse', () => {
  let tmpDir: string;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'comet-external-parse-'));
  });
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('classifies mirror root, manifest, and offline package forms', async () => {
    const { classifySource } = await import('../../../domains/external-source/parse.js');
    const mirror = path.join(tmpDir, 'mirror');
    fs.mkdirSync(mirror);
    const manifest = path.join(tmpDir, 'sources.yaml');
    fs.writeFileSync(manifest, 'sources: {}\n');
    expect(classifySource(mirror)).toBe('mirror-root');
    expect(classifySource(manifest)).toBe('manifest');
    expect(classifySource(path.join(tmpDir, 'bundle.tar.gz'))).toBe('offline-package');
  });

  it('parses npm registry, file, local, and git source values with priority', async () => {
    const { parseSourceValue } = await import('../../../domains/external-source/parse.js');
    expect(parseSourceValue('npm://registry.example.com')).toEqual({
      kind: 'npm-registry',
      registryUrl: 'npm://registry.example.com',
    });
    expect(parseSourceValue('file:///opt/mirrors/x.tgz')).toEqual({
      kind: 'local',
      path: '/opt/mirrors/x.tgz',
    });
    const localDir = path.join(tmpDir, 'local');
    fs.mkdirSync(localDir);
    expect(parseSourceValue(localDir)).toEqual({ kind: 'local', path: localDir });
    expect(parseSourceValue('git@gitlab.example.com:org/repo.git')).toEqual({
      kind: 'git',
      url: 'git@gitlab.example.com:org/repo.git',
    });
  });

  it('resolves a mirror root by combining sources.yaml and subdirectory inference', async () => {
    fs.mkdirSync(path.join(tmpDir, 'openspec'));
    fs.writeFileSync(
      path.join(tmpDir, 'sources.yaml'),
      'sources:\n  superpowers: /opt/mirrors/sp\n  codegraph: npm://registry.example.com\n',
    );
    const { resolveExternalSource } = await import('../../../domains/external-source/parse.js');
    const resolved = await resolveExternalSource(tmpDir);
    expect(resolved.form).toBe('mirror-root');
    expect(resolved.sources.openspec).toEqual({
      kind: 'local',
      path: path.join(tmpDir, 'openspec'),
    });
    expect(resolved.sources.superpowers).toEqual({ kind: 'local', path: '/opt/mirrors/sp' });
    expect(resolved.sources.codegraph).toEqual({
      kind: 'npm-registry',
      registryUrl: 'npm://registry.example.com',
    });
  });

  it('throws for missing source under offline mode but returns null otherwise', async () => {
    fs.mkdirSync(path.join(tmpDir, 'openspec'));
    const { resolveExternalSource, resolveDependencySource } =
      await import('../../../domains/external-source/parse.js');
    const resolved = await resolveExternalSource(tmpDir);
    expect(resolveDependencySource('superpowers', resolved, { offline: false })).toBeNull();
    expect(() => resolveDependencySource('superpowers', resolved, { offline: true })).toThrow(
      /no offline source/i,
    );
  });

  it('throws a clear error for an unrecognized source value', async () => {
    const { parseSourceValue } = await import('../../../domains/external-source/parse.js');
    expect(() => parseSourceValue('registry:not-a-real-form')).toThrow(/unrecognized|ambiguous/i);
  });
});
