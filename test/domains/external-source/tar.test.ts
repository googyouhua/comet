import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

describe('tar', () => {
  let tmpDir: string;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'comet-tar-'));
  });
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('round-trips files and directories through createTarGz and extractTarGz', async () => {
    const { createTarGz, extractTarGz } = await import('../../../domains/external-source/tar.js');
    const archive = createTarGz([
      { path: 'openspec/openspec-1.0.0.tgz', type: 'file', data: Buffer.from('opaque') },
      { path: 'manifest.json', type: 'file', data: Buffer.from('{"format":"x"}') },
    ]);
    const dest = path.join(tmpDir, 'out');
    const written = await extractTarGz(archive, dest);
    expect(written).toEqual(['openspec/openspec-1.0.0.tgz', 'manifest.json']);
    expect(fs.readFileSync(path.join(dest, 'manifest.json'), 'utf8')).toBe('{"format":"x"}');
  });

  it('produces archives the system tar can list and extract', async () => {
    const { createTarGz } = await import('../../../domains/external-source/tar.js');
    const archive = createTarGz([
      { path: 'superpowers/.claude/skills/a/SKILL.md', type: 'file', data: Buffer.from('hi') },
    ]);
    const archivePath = path.join(tmpDir, 'bundle.tar.gz');
    fs.writeFileSync(archivePath, archive);
    execFileSync('tar', ['-xzf', archivePath, '-C', tmpDir], { shell: false });
    expect(
      fs.readFileSync(path.join(tmpDir, 'superpowers/.claude/skills/a/SKILL.md'), 'utf8'),
    ).toBe('hi');
  });

  it('extracts archives produced by the system tar (long names via GNU/pax headers)', async () => {
    const src = path.join(tmpDir, 'src');
    const longDir = path.join(
      src,
      'openspec',
      'some-very-long-directory-name-that-exceeds-the-ustar-limit'.repeat(2),
    );
    fs.mkdirSync(longDir, { recursive: true });
    fs.writeFileSync(path.join(longDir, 'file.txt'), 'payload');
    const archivePath = path.join(tmpDir, 'sys.tar.gz');
    execFileSync('tar', ['-czf', archivePath, '-C', src, '.'], { shell: false });
    const { extractTarGz } = await import('../../../domains/external-source/tar.js');
    const dest = path.join(tmpDir, 'out');
    const written = await extractTarGz(fs.readFileSync(archivePath), dest);
    expect(written.some((p) => p.endsWith('file.txt'))).toBe(true);
    expect(
      fs.readFileSync(
        path.join(
          dest,
          'openspec',
          'some-very-long-directory-name-that-exceeds-the-ustar-limit'.repeat(2),
          'file.txt',
        ),
        'utf8',
      ),
    ).toBe('payload');
  });

  it('rejects path traversal entries', async () => {
    const { createTarGz, extractTarGz } = await import('../../../domains/external-source/tar.js');
    const archive = createTarGz([{ path: '../escape.txt', type: 'file', data: Buffer.from('x') }]);
    await expect(extractTarGz(archive, path.join(tmpDir, 'out'))).rejects.toThrow();
  });

  it('detects a gzip member via magic bytes', async () => {
    const { createTarGz, isTarGz } = await import('../../../domains/external-source/tar.js');
    expect(isTarGz(createTarGz([{ path: 'a', type: 'file', data: Buffer.from('1') }]))).toBe(true);
    expect(isTarGz(Buffer.from('plain text'))).toBe(false);
  });
});
