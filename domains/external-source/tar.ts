import fs from 'fs';
import path from 'path';
import { gzipSync, gunzipSync } from 'zlib';

export type TarEntryType = 'file' | 'directory';
export type TarEntry = {
  path: string;
  type: TarEntryType;
  data?: Buffer;
  mode?: number;
};

const BLOCK_SIZE = 512;
const USTAR_MAGIC = Buffer.from('ustar\u000000');
const GZIP_MAGIC = Buffer.from([0x1f, 0x8b]);

export function isTarGz(input: Buffer): boolean {
  return input.length > 2 && input[0] === GZIP_MAGIC[0] && input[1] === GZIP_MAGIC[1];
}

function normalizeEntryPath(entryPath: string): string {
  return entryPath.replaceAll('\\', '/').replace(/^\.\//u, '');
}

function checksum(header: Buffer): void {
  header.fill(0x20, 148, 156); // checksum field is treated as spaces in the checksum calculation
  let sum = 0;
  for (let index = 0; index < BLOCK_SIZE; index++) sum += header[index];
  header.write(sum.toString(8).padStart(6, '0'), 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 0x20;
}

function makeHeader(entry: TarEntry, name: string): Buffer {
  const header = Buffer.alloc(BLOCK_SIZE);
  const mode = entry.type === 'directory' ? 0o755 : (entry.mode ?? 0o644);
  const size = entry.type === 'directory' ? 0 : (entry.data?.length ?? 0);
  header.write(name, 0, 100, 'utf8');
  header.write(mode.toString(8).padStart(7, '0'), 100, 7, 'ascii');
  header.write('0000000', 108, 7, 'ascii');
  header.write('0000000', 116, 7, 'ascii');
  header.write('0000000', 124, 7, 'ascii');
  header.write(size.toString(8).padStart(11, '0'), 124, 11, 'ascii');
  header.write(
    Math.floor(Date.now() / 1000)
      .toString(8)
      .padStart(11, '0'),
    136,
    11,
    'ascii',
  );
  header.write(entry.type === 'directory' ? '5' : '0', 156, 1, 'ascii');
  USTAR_MAGIC.copy(header, 257);
  header.write('root', 265, 31, 'utf8');
  header.write('root', 297, 31, 'utf8');
  checksum(header);
  return header;
}

function tarBlocks(entries: TarEntry[]): Buffer[] {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const entryName = normalizeEntryPath(entry.path);
    if (Buffer.byteLength(entryName, 'utf8') > 100) {
      const nameBuffer = Buffer.from(entryName, 'utf8');
      const longHeader = makeHeader(
        { path: entryName, type: 'file', data: nameBuffer },
        '././@LongLink',
      );
      longHeader.write('L', 156, 1, 'ascii');
      checksum(longHeader);
      blocks.push(longHeader, nameBuffer);
      blocks.push(Buffer.alloc((BLOCK_SIZE - (nameBuffer.length % BLOCK_SIZE)) % BLOCK_SIZE));
    }
    blocks.push(makeHeader(entry, entryName));
    if (entry.type === 'file' && entry.data && entry.data.length > 0) {
      blocks.push(entry.data);
      blocks.push(Buffer.alloc((BLOCK_SIZE - (entry.data.length % BLOCK_SIZE)) % BLOCK_SIZE));
    }
  }
  blocks.push(Buffer.alloc(BLOCK_SIZE), Buffer.alloc(BLOCK_SIZE));
  return blocks;
}

export function createTarGz(entries: TarEntry[]): Buffer {
  return gzipSync(Buffer.concat(tarBlocks(entries)));
}

export async function createTarGzFromDir(dir: string, relativePrefix?: string): Promise<Buffer> {
  const entries: TarEntry[] = [];
  const prefix = relativePrefix ? `${relativePrefix}/` : '';
  const walk = async (relative: string): Promise<void> => {
    const abs = path.join(dir, relative);
    const dirents = await fs.promises.readdir(abs, { withFileTypes: true });
    for (const dirent of dirents) {
      const entryRelative = relative ? `${relative}/${dirent.name}` : dirent.name;
      const entryAbs = path.join(abs, dirent.name);
      if (dirent.isDirectory()) {
        entries.push({ path: `${prefix}${entryRelative}`, type: 'directory' });
        await walk(entryRelative);
      } else if (dirent.isFile()) {
        entries.push({
          path: `${prefix}${entryRelative}`,
          type: 'file',
          data: await fs.promises.readFile(entryAbs),
        });
      }
    }
  };
  await walk('');
  return createTarGz(entries);
}

function safeJoin(destDir: string, entryPath: string): string {
  const resolved = path.resolve(destDir, entryPath);
  const destRoot = path.resolve(destDir);
  const relative = path.relative(destRoot, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Refusing to extract tar entry outside the destination: ${entryPath}`);
  }
  return resolved;
}

function parsePaxPath(pax: string): string | null {
  for (const record of pax.split('\n')) {
    const match = /^(\d+)\s+([^=]+)=([^\n]*)$/u.exec(record);
    if (match && match[2] === 'path') return match[3];
  }
  return null;
}

export async function extractTarGz(tarGz: Buffer, destDir: string): Promise<string[]> {
  if (!isTarGz(tarGz)) throw new Error('Not a gzip archive');
  const tar = gunzipSync(tarGz);
  const written: string[] = [];
  let offset = 0;
  let pendingName: string | null = null;
  let pendingPaxPath: string | null = null;

  const readName = (): string | null => {
    const name = tar
      .subarray(offset, offset + 100)
      .toString('utf8')
      .replace(/\u0000.*$/u, '');
    return name || null;
  };
  const readSize = (): number =>
    Number.parseInt(
      tar
        .subarray(offset + 124, offset + 136)
        .toString('utf8')
        .trim() || '0',
      8,
    );
  const readType = (): string => String.fromCharCode(tar[offset + 156]);

  while (offset + BLOCK_SIZE <= tar.length) {
    const name = readName();
    const size = readSize();
    const type = readType();
    if (
      name === null &&
      size === 0 &&
      tar.subarray(offset, offset + BLOCK_SIZE).every((b) => b === 0)
    ) {
      break; // end-of-archive
    }
    if (type === 'L') {
      pendingName = tar
        .subarray(offset + BLOCK_SIZE, offset + BLOCK_SIZE + size)
        .toString('utf8')
        .replace(/\u0000.*$/u, '');
      offset += BLOCK_SIZE + Math.ceil(size / BLOCK_SIZE) * BLOCK_SIZE;
      continue;
    }
    if (type === 'x') {
      const pax = tar.subarray(offset + BLOCK_SIZE, offset + BLOCK_SIZE + size).toString('utf8');
      const paxPath = parsePaxPath(pax);
      if (paxPath !== null) pendingPaxPath = paxPath;
      offset += BLOCK_SIZE + Math.ceil(size / BLOCK_SIZE) * BLOCK_SIZE;
      continue;
    }
    const entryName = (pendingPaxPath ?? pendingName ?? name ?? '').replace(/^\.\//u, '');
    pendingName = null;
    pendingPaxPath = null;
    if (entryName === '') {
      offset += BLOCK_SIZE + Math.ceil(size / BLOCK_SIZE) * BLOCK_SIZE;
      continue;
    }
    if (type === '5') {
      fs.mkdirSync(safeJoin(destDir, entryName), { recursive: true });
    } else if (type === '0' || type === '\u0000') {
      const target = safeJoin(destDir, entryName);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const data = tar.subarray(offset + BLOCK_SIZE, offset + BLOCK_SIZE + size);
      fs.writeFileSync(target, data);
      written.push(entryName);
    } else {
      throw new Error(`Unsupported tar entry type "${type}" for "${entryName}"`);
    }
    offset += BLOCK_SIZE + Math.ceil(size / BLOCK_SIZE) * BLOCK_SIZE;
  }
  return written;
}
