import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';

vi.mock('../../app/cli/comet-banner.js', () => ({
  printCometBanner: vi.fn(async () => undefined),
}));

vi.mock('../../platform/version/version.js', () => ({
  getCurrentVersion: vi.fn(() => '0.0.0-test'),
  getLatestVersion: vi.fn(async () => '0.0.0-test'),
  printVersionInfo: vi.fn(async () => ({
    currentVersion: '0.0.0-test',
    latestVersion: '0.0.0-test',
    hasUpdate: false,
    checked: false,
  })),
}));

vi.mock('@inquirer/prompts', () => ({
  select: vi.fn(async () => undefined),
  checkbox: vi.fn(async () => []),
}));

vi.mock('../../platform/install/detect.js', () => ({
  detectPlatforms: vi.fn(async () => new Set()),
  hasPlatformDetectionPath: vi.fn(async () => false),
  hasSkills: vi.fn(async () => false),
  getBaseDir: vi.fn((scope, projectPath) => projectPath),
}));

vi.mock('../../domains/skill/platform-install.js', () => ({
  copyCometSkillsForPlatform: vi.fn(async () => ({ copied: 0, failed: 0 })),
  copyCometRulesForPlatform: vi.fn(async () => ({ copied: 0, failed: 0 })),
  installCometHooksForPlatform: vi.fn(async () => ({
    status: 'skipped',
    reason: undefined,
    cleanupFailed: 0,
  })),
  createWorkingDirs: vi.fn(async () => undefined),
  mergeProjectConfig: vi.fn(async () => undefined),
  prepareNativeSkillInstallTarget: vi.fn(async () => undefined),
  getManifestSkills: vi.fn(async () => []),
  prepareManagedSkillCopyTarget: vi.fn(async () => undefined),
}));

vi.mock('../../domains/integrations/openspec.js', () => ({
  installOpenSpec: vi.fn(async () => 'installed'),
  isCommandAvailable: vi.fn(() => false),
  isProjectMutationGuardError: vi.fn(
    (error: unknown) => (error as Error | undefined)?.name === 'ProjectMutationGuardError',
  ),
}));

vi.mock('../../domains/integrations/superpowers.js', () => ({
  installSuperpowersForPlatforms: vi.fn(async () => 'installed'),
}));

vi.mock('../../domains/integrations/codegraph.js', () => ({
  hasCodegraphProjectIndex: vi.fn(() => false),
  initializeCodegraphProject: vi.fn(async () => 'installed'),
  inspectCodegraphIndex: vi.fn(() => ({
    status: 'cli_missing',
    reindexRecommended: false,
    pendingRefs: 0,
  })),
  installCodegraph: vi.fn(async () => 'installed'),
  resolveCodegraphCommand: vi.fn(() => null),
}));

import { initCommand } from '../../app/commands/init.js';
import { updateCommand } from '../../app/commands/update.js';

describe('offline option validation', () => {
  it('throws when init --offline is given without --source', async () => {
    const projectPath = await fs.mkdtemp(path.join(os.tmpdir(), 'comet-init-offline-'));

    try {
      await expect(
        initCommand(projectPath, { offline: true, yes: true, scope: 'global' }),
      ).rejects.toThrow(/--source/i);
    } finally {
      await fs.rm(projectPath, { recursive: true, force: true });
    }
  });

  it('throws when update --offline is given without --source', async () => {
    const projectPath = await fs.mkdtemp(path.join(os.tmpdir(), 'comet-update-offline-'));

    try {
      await expect(
        updateCommand(projectPath, { offline: true, json: true, skipNpm: true }),
      ).rejects.toThrow(/--source/i);
    } finally {
      await fs.rm(projectPath, { recursive: true, force: true });
    }
  });
});

describe('init offline flow', () => {
  let tmpDir: string;
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'comet-init-offline-'));
  });
  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('passes the resolved mirror source into all three installers', async () => {
    mkdirSync(path.join(tmpDir, 'openspec'));
    mkdirSync(path.join(tmpDir, 'superpowers'));
    mkdirSync(path.join(tmpDir, 'codegraph'));
    const { initCommand } = await import('../../app/commands/init.js');
    const { installOpenSpec } = await import('../../domains/integrations/openspec.js');
    const { installSuperpowersForPlatforms } =
      await import('../../domains/integrations/superpowers.js');
    const { installCodegraph } = await import('../../domains/integrations/codegraph.js');

    await initCommand(tmpDir, {
      yes: true,
      scope: 'global',
      offline: true,
      source: tmpDir,
    });

    const openSpecArgs = vi.mocked(installOpenSpec).mock.calls.at(-1);
    expect(openSpecArgs?.at(-1)).toEqual(
      expect.objectContaining({ kind: 'local', path: path.join(tmpDir, 'openspec') }),
    );
    const superpowersArgs = vi.mocked(installSuperpowersForPlatforms).mock.calls.at(-1);
    expect(superpowersArgs?.at(-1)).toEqual(
      expect.objectContaining({ kind: 'local', path: path.join(tmpDir, 'superpowers') }),
    );
    const codegraphArgs = vi.mocked(installCodegraph).mock.calls.at(-1);
    expect(codegraphArgs?.at(-1)).toEqual(
      expect.objectContaining({ kind: 'local', path: path.join(tmpDir, 'codegraph') }),
    );
  });

  it('rejects --codegraph init under --offline instead of silently dropping the offline source and installing the public package', async () => {
    mkdirSync(path.join(tmpDir, 'openspec'));
    mkdirSync(path.join(tmpDir, 'superpowers'));
    mkdirSync(path.join(tmpDir, 'codegraph'));
    const { initCommand } = await import('../../app/commands/init.js');
    const { initializeCodegraphProject } = await import('../../domains/integrations/codegraph.js');

    await expect(
      initCommand(tmpDir, {
        yes: true,
        scope: 'project',
        offline: true,
        source: tmpDir,
        codegraph: 'init',
      }),
    ).rejects.toThrow(/codegraph init/iu);
    expect(initializeCodegraphProject).not.toHaveBeenCalled();
  });

  it('rejects a git source for OpenSpec under --offline instead of silently falling back to the public registry', async () => {
    mkdirSync(path.join(tmpDir, 'superpowers'));
    mkdirSync(path.join(tmpDir, 'codegraph'));
    writeFileSync(
      path.join(tmpDir, 'sources.yaml'),
      'sources:\n  openspec: git@example.com:org/openspec.git\n',
    );
    const { initCommand } = await import('../../app/commands/init.js');
    const { installOpenSpec } = await import('../../domains/integrations/openspec.js');

    await expect(
      initCommand(tmpDir, { yes: true, scope: 'global', offline: true, source: tmpDir }),
    ).rejects.toThrow(/openspec.*git|git.*openspec|offline/iu);
    expect(installOpenSpec).not.toHaveBeenCalled();
  });
});
