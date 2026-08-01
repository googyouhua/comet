import fs from 'fs';
import path from 'path';
import { parse } from 'yaml';
import type { ExternalDependencyId } from './types.js';

export type SourcesYamlDocument = {
  sources: Record<string, unknown>;
  metadata?: Record<string, unknown>;
};

const KNOWN_DEPS: ExternalDependencyId[] = ['openspec', 'superpowers', 'codegraph'];

export function parseSourcesYaml(text: string): SourcesYamlDocument {
  const value = parse(text);
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { sources: {} };
  }
  const record = value as Record<string, unknown>;
  const sources = record.sources;
  return {
    sources:
      sources && typeof sources === 'object' && !Array.isArray(sources)
        ? (sources as Record<string, unknown>)
        : {},
    ...(record.metadata !== undefined
      ? { metadata: record.metadata as Record<string, unknown> }
      : {}),
  };
}

export async function readSourcesYaml(dir: string): Promise<SourcesYamlDocument | null> {
  for (const name of ['sources.yaml', 'sources.yml', 'sources.json']) {
    const candidate = path.join(dir, name);
    try {
      return parseSourcesYaml(await fs.promises.readFile(candidate, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return null;
}

export async function inferMirrorSubdirs(
  dir: string,
): Promise<Partial<Record<ExternalDependencyId, string>>> {
  const result: Partial<Record<ExternalDependencyId, string>> = {};
  for (const dep of KNOWN_DEPS) {
    const candidate = path.join(dir, dep);
    try {
      const stat = await fs.promises.stat(candidate);
      if (stat.isDirectory()) result[dep] = candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return result;
}
