import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

vi.mock('../../domains/external-source/bundle.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../domains/external-source/bundle.js')>();
  return {
    ...actual,
    createOfflineBundle: vi.fn(async (outDir: string, options: { version: string }) => ({
      path: path.join(outDir, `comet-offline-${options.version}.tar.gz`),
      manifest: {
        format: 'comet.offline.v1',
        packageVersion: options.version,
        components: ['openspec'],
        sources: {},
        builtAt: new Date().toISOString(),
      },
    })),
  };
});

describe('bundle offline command', () => {
  let tmpDir: string;
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'comet-bundle-offline-'));
  });
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('invokes createOfflineBundle with the resolved out dir and version', async () => {
    const { bundleOfflineCommand } = await import('../../app/commands/bundle-offline.js');
    const { createOfflineBundle } = await import('../../domains/external-source/bundle.js');
    const result = await bundleOfflineCommand(tmpDir, { components: ['openspec'], json: true });
    expect(result.status).toBe('complete');
    expect(createOfflineBundle).toHaveBeenCalledWith(
      expect.stringContaining(tmpDir),
      expect.objectContaining({ components: ['openspec'] }),
    );
  });

  it('rejects unknown components and lists valid names including comet', async () => {
    const { bundleOfflineCommand } = await import('../../app/commands/bundle-offline.js');
    await expect(bundleOfflineCommand(tmpDir, { components: ['bogus'] })).rejects.toThrow(
      /Unknown offline component\(s\): bogus\. Valid components: comet, openspec, superpowers, codegraph/u,
    );
  });
});
