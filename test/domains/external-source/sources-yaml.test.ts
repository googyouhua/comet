import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

const MODULE = '../../..' as const;

describe('sources-yaml', () => {
  let tmpDir: string;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'comet-sources-yaml-'));
  });
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('parses a sources.yaml with per-dependency values', async () => {
    const { parseSourcesYaml } = await import(`${MODULE}/domains/external-source/sources-yaml.js`);
    const doc = parseSourcesYaml(
      'sources:\n  openspec: npm://registry.example.com\n  superpowers: /opt/mirrors/sp\n  codegraph: file:///opt/mirrors/cg.tgz\n',
    );
    expect(doc.sources.openspec).toBe('npm://registry.example.com');
    expect(doc.sources.superpowers).toBe('/opt/mirrors/sp');
    expect(doc.sources.codegraph).toBe('file:///opt/mirrors/cg.tgz');
  });

  it('returns null when the mirror root has no sources.yaml', async () => {
    const { readSourcesYaml } = await import(`${MODULE}/domains/external-source/sources-yaml.js`);
    expect(await readSourcesYaml(tmpDir)).toBeNull();
  });

  it('infers subdirectories for deps that have no explicit sources.yaml', async () => {
    fs.mkdirSync(path.join(tmpDir, 'openspec'));
    fs.mkdirSync(path.join(tmpDir, 'superpowers'));
    const { inferMirrorSubdirs } = await import(
      `${MODULE}/domains/external-source/sources-yaml.js`
    );
    const inferred = await inferMirrorSubdirs(tmpDir);
    expect(inferred.openspec).toBe(path.join(tmpDir, 'openspec'));
    expect(inferred.superpowers).toBe(path.join(tmpDir, 'superpowers'));
    expect(inferred.codegraph).toBeUndefined();
  });
});
