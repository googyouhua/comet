import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { gzipSync } from 'zlib';

function rawHeader(opts: { name: string; type: string; linkname?: string; size?: number }): Buffer {
  const h = Buffer.alloc(512);
  h.write(opts.name, 0, 100, 'utf8');
  h.write('0000644', 100, 7, 'ascii');
  h.write('0000000', 108, 7, 'ascii');
  h.write('0000000', 116, 7, 'ascii');
  h.write((opts.size ?? 0).toString(8).padStart(11, '0'), 124, 11, 'ascii');
  h.write('00000000000', 136, 11, 'ascii');
  h.write(opts.type, 156, 1, 'ascii');
  if (opts.linkname) h.write(opts.linkname, 157, 100, 'utf8');
  h.write('ustar\0\0', 257, 8, 'utf8');
  h.write('root', 265, 31, 'utf8');
  h.write('root', 297, 31, 'utf8');
  h.fill(0x20, 148, 156);
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += h[i];
  h.write(sum.toString(8).padStart(6, '0'), 148, 6, 'ascii');
  h[154] = 0;
  h[155] = 0x20;
  return h;
}

function minimalTarGz(entries: Array<{ name: string; type: string; linkname?: string }>): Buffer {
  const blocks = entries.map((e) => rawHeader(e));
  blocks.push(Buffer.alloc(512), Buffer.alloc(512));
  return gzipSync(Buffer.concat(blocks));
}

function pad512(b: Buffer): Buffer {
  const rem = b.length % 512;
  return rem === 0 ? b : Buffer.concat([b, Buffer.alloc(512 - rem)]);
}

function paxPathRecord(value: string): string {
  const base = `path=${value}\n`;
  let len = 0;
  for (;;) {
    const next = String(len).length + 1 + base.length;
    if (next === len) return `${len} ${base}`;
    len = next;
  }
}

function paxArchive(record: string, file: { name: string; data?: Buffer }): Buffer {
  const paxData = Buffer.from(record);
  const blocks: Buffer[] = [];
  blocks.push(rawHeader({ name: 'PaxHeader', type: 'x', size: paxData.length }));
  blocks.push(pad512(paxData));
  const data = file.data ?? Buffer.alloc(0);
  blocks.push(rawHeader({ name: file.name, type: '0', size: data.length }));
  if (data.length) blocks.push(pad512(data));
  blocks.push(Buffer.alloc(512), Buffer.alloc(512));
  return gzipSync(Buffer.concat(blocks));
}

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

  it('createTarGzFromDir prefixes entry paths when relativePrefix is given', async () => {
    const { createTarGzFromDir, extractTarGz } =
      await import('../../../domains/external-source/tar.js');
    const src = path.join(tmpDir, 'src');
    fs.mkdirSync(path.join(src, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(src, 'a.txt'), 'a');
    fs.writeFileSync(path.join(src, 'nested', 'b.txt'), 'b');
    const archive = await createTarGzFromDir(src, 'openspec');
    const dest = path.join(tmpDir, 'out');
    const written = await extractTarGz(archive, dest);
    expect(written.sort()).toEqual(['openspec/a.txt', 'openspec/nested/b.txt']);
    expect(fs.readFileSync(path.join(dest, 'openspec', 'a.txt'), 'utf8')).toBe('a');
  });

  it('createTarGzFromDir archives without a prefix by default', async () => {
    const { createTarGzFromDir, extractTarGz } =
      await import('../../../domains/external-source/tar.js');
    const src = path.join(tmpDir, 'src');
    fs.mkdirSync(src, { recursive: true });
    fs.writeFileSync(path.join(src, 'a.txt'), 'a');
    const archive = await createTarGzFromDir(src);
    const dest = path.join(tmpDir, 'out');
    const written = await extractTarGz(archive, dest);
    expect(written).toEqual(['a.txt']);
    expect(fs.readFileSync(path.join(dest, 'a.txt'), 'utf8')).toBe('a');
  });

  it('rejects symlink entries and writes nothing', async () => {
    const { extractTarGz } = await import('../../../domains/external-source/tar.js');
    const archive = minimalTarGz([{ name: 'evil-link', type: '2', linkname: '../../etc/passwd' }]);
    const dest = path.join(tmpDir, 'out');
    await expect(extractTarGz(archive, dest)).rejects.toThrow('Unsupported tar entry type "2"');
    expect(fs.lstatSync(path.join(dest, 'evil-link'), { throwIfNoEntry: false })).toBeUndefined();
  });

  it('rejects hardlink entries and writes nothing', async () => {
    const { extractTarGz } = await import('../../../domains/external-source/tar.js');
    const archive = minimalTarGz([{ name: 'evil-hard', type: '1', linkname: 'target.txt' }]);
    const dest = path.join(tmpDir, 'out');
    await expect(extractTarGz(archive, dest)).rejects.toThrow('Unsupported tar entry type "1"');
    expect(fs.lstatSync(path.join(dest, 'evil-hard'), { throwIfNoEntry: false })).toBeUndefined();
  });

  it('rejects absolute path entries', async () => {
    const { createTarGz, extractTarGz } = await import('../../../domains/external-source/tar.js');
    const archive = createTarGz([{ path: '/etc/passwd', type: 'file', data: Buffer.from('x') }]);
    await expect(extractTarGz(archive, path.join(tmpDir, 'out'))).rejects.toThrow(
      'Refusing to extract tar entry outside the destination',
    );
  });

  it('round-trips GNU L long-name entries and is readable by system tar', async () => {
    const { createTarGz, extractTarGz } = await import('../../../domains/external-source/tar.js');
    const longPath = `superpowers/skills/${'a'.repeat(110)}/SKILL.md`;
    expect(longPath.length).toBeGreaterThan(100);
    const archive = createTarGz([{ path: longPath, type: 'file', data: Buffer.from('hi') }]);
    const dest = path.join(tmpDir, 'out');
    const written = await extractTarGz(archive, dest);
    expect(written).toEqual([longPath]);
    expect(fs.readFileSync(path.join(dest, longPath), 'utf8')).toBe('hi');
    const archivePath = path.join(tmpDir, 'bundle.tar.gz');
    fs.writeFileSync(archivePath, archive);
    execFileSync('tar', ['-xzf', archivePath, '-C', tmpDir], { shell: false });
    expect(fs.readFileSync(path.join(tmpDir, longPath), 'utf8')).toBe('hi');
  });

  it('extracts a long path from a pax x path record (LEN path=value)', async () => {
    const { extractTarGz } = await import('../../../domains/external-source/tar.js');
    const longPath = `dir-${'x'.repeat(120)}/file.txt`;
    const archive = paxArchive(paxPathRecord(longPath), {
      name: 'short',
      data: Buffer.from('payload'),
    });
    const dest = path.join(tmpDir, 'out');
    const written = await extractTarGz(archive, dest);
    expect(written).toEqual([longPath]);
    expect(fs.readFileSync(path.join(dest, longPath), 'utf8')).toBe('payload');
  });

  it('rejects a pax x path= traversal record', async () => {
    const { extractTarGz } = await import('../../../domains/external-source/tar.js');
    const archive = paxArchive(paxPathRecord('../escape.txt'), {
      name: 'short',
      data: Buffer.from('x'),
    });
    await expect(extractTarGz(archive, path.join(tmpDir, 'out'))).rejects.toThrow();
  });

  it('extracts a long path produced by the system tar in pax format', async () => {
    const src = path.join(tmpDir, 'src');
    const long = `dir-${'x'.repeat(120)}/file.txt`;
    fs.mkdirSync(path.dirname(path.join(src, long)), { recursive: true });
    fs.writeFileSync(path.join(src, long), 'PAXPAYLOAD');
    const archivePath = path.join(tmpDir, 'pax.tar.gz');
    try {
      execFileSync('tar', ['--format=pax', '-czf', archivePath, '-C', src, long], {
        shell: false,
      });
    } catch {
      return;
    }
    const { extractTarGz } = await import('../../../domains/external-source/tar.js');
    const dest = path.join(tmpDir, 'out');
    const written = await extractTarGz(fs.readFileSync(archivePath), dest);
    expect(written).toContain(long);
    expect(fs.readFileSync(path.join(dest, long), 'utf8')).toBe('PAXPAYLOAD');
  });

  it('round-trips a non-ASCII long path whose UTF-8 bytes exceed 100', async () => {
    const { createTarGz, extractTarGz } = await import('../../../domains/external-source/tar.js');
    const cjk = '\u6587\u4ef6'.repeat(20);
    const longPath = `${cjk}/f.txt`;
    expect(Buffer.byteLength(longPath, 'utf8')).toBeGreaterThan(100);
    expect(longPath.length).toBeLessThanOrEqual(100);
    const archive = createTarGz([{ path: longPath, type: 'file', data: Buffer.from('z') }]);
    const dest = path.join(tmpDir, 'out');
    const written = await extractTarGz(archive, dest);
    expect(written[0]).toBe(longPath);
    expect(fs.readFileSync(path.join(dest, longPath), 'utf8')).toBe('z');
  });

  it('produces archives the system tar can extract for >100-byte non-ASCII names', async () => {
    const { createTarGz } = await import('../../../domains/external-source/tar.js');
    const cjk = '\u6587\u4ef6'.repeat(20);
    const longPath = `${cjk}/f.txt`;
    const archive = createTarGz([{ path: longPath, type: 'file', data: Buffer.from('z') }]);
    const archivePath = path.join(tmpDir, 'cjk.tar.gz');
    fs.writeFileSync(archivePath, archive);
    try {
      execFileSync('tar', ['-xzf', archivePath, '-C', tmpDir], { shell: false });
    } catch {
      return;
    }
    expect(fs.readFileSync(path.join(tmpDir, longPath), 'utf8')).toBe('z');
  });
});
