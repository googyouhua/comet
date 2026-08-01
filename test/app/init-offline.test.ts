import { describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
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
  isCommandAvailable: vi.fn(async () => false),
  isProjectMutationGuardError: vi.fn(
    (error: unknown) => (error as Error | undefined)?.name === 'ProjectMutationGuardError',
  ),
}));

vi.mock('../../domains/integrations/superpowers.js', () => ({
  installSuperpowersForPlatforms: vi.fn(async () => 'installed'),
}));

vi.mock('../../domains/integrations/codegraph.js', () => ({
  hasCodegraphProjectIndex: vi.fn(async () => false),
  initializeCodegraphProject: vi.fn(async () => 'installed'),
  inspectCodegraphIndex: vi.fn(async () => ({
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
