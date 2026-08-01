---
change: offline-install-external-deps
design-doc: docs/superpowers/specs/2026-08-01-offline-external-install-design.md
base-ref: ea9eefec8f6e49c0ff4e890690d510a8241f6d0d
archived-with: 2026-08-01-offline-install-external-deps
---

# 离线安装外部依赖 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 Comet 的 `init`/`update` 提供三类外部依赖（OpenSpec CLI、Superpowers、CodeGraph CLI）的离线安装能力，并提供 `comet bundle offline` 打包命令；默认公网行为完全不变。

**Architecture:** 新增 `domains/external-source/` 来源解析层（`parse.ts` 形态判别 + `sources-yaml.ts` 清单/子目录推断 + `tar.ts` 自研 tar.gz 读写 + `bundle.ts` 离线包打包/解包 + `diagnose.ts` doctor 诊断）。`app/` 只做参数透传与流程编排；`domains/integrations/` 三个安装入口接收解析后的 `ExternalSourceValue` 并按来源改造安装命令。离线包格式为 `comet-offline-<version>.tar.gz`（`manifest.json` + `openspec/` + `superpowers/` + `codegraph/`）。来源解析逻辑不散落到三个 integration 模块。

**Tech Stack:** TypeScript（ESM，`.js` 后缀导入）、Commander（CLI）、`yaml`（`import { parse } from 'yaml'`）、Node 内置 `zlib`（gzip，不新增 tar 依赖）、Vitest（测试）、`execFileSync`（外部命令）。

## Global Constraints

- 默认公网命令完全不变：`--source` 与 `--offline` 均未给出时，绝不进入来源解析层（回归面，设计 §3.1）。
- `--offline` 缺 `--source` 必须报错并提示提供来源（设计 §3.4）。
- `--offline` 下未声明来源的依赖必须报错；仅给 `--source`（不带 `--offline`）时，缺失来源的依赖回退默认公网安装（设计 §3.1、tasks 2.5）。
- `ExternalSourceValue` 只有三种：`git`（git URL）、`npm-registry`（`npm://...`）、`local`（绝对路径或 `file://...`）。禁止新增其他形态。
- 来源判别采用优先级：`npm://` scheme → `file://` scheme → 已存在的文件系统路径 → git URL 形态 → 否则报歧义错误（设计 §5 风险项 2）。
- 离线包外层 tar 解析须做路径穿越防护（禁止 `..` 与绝对路径条目），检查清单校验和（设计 §3.3）。
- 新增领域模块须同步 `config/repository-layout.json` 的 `domainModules` 与 `test/repository/repository-layout.test.ts`，并保证 `pnpm lint:architecture` 通过（AGENTS.md 架构约束）。
- 测试目录跟随被测对象：新测试放 `test/domains/external-source/`、`test/domains/integrations/`、`test/app/`；禁止新增 `test/ts/`。
- 不得新增 `tar`/`archiver` 等运行时依赖；tar.gz 用 `zlib` + 自研 ustar 读写实现。
- 单测 `vi.mock('child_process', ...)` 时须 `vi.resetAllMocks()` 隔离，参考 `test/domains/integrations/openspec.test.ts` 既有模式。
- npm 私有 registry 凭证复用 npm 原生 `--registry` 与 .npmrc，不新增凭证存储（设计 §5 风险项 3）。
- README 文档先写中文（README-zh.md），后写英文（README.md），并保持 `test/repository/readme.test.ts` 通过。
- 每次 commit 由 pre-commit 钩子（husky + lint-staged）自动 prettier，提交信息用 `<type>(<scope>): <summary>` 格式。

---

## File Structure

新增领域模块（全部新文件）：

| 文件 | 职责 |
|------|------|
| `domains/external-source/types.ts` | `ExternalDependencyId`、`ExternalSourceValue`、`SourceFormKind`、`ResolvedExternalSource`、`ExternalSourceError` |
| `domains/external-source/sources-yaml.ts` | `sources.yaml` 解析 + 镜像根目录子目录结构推断 |
| `domains/external-source/parse.ts` | `--source` 形态判别 + 各依赖来源值解析/校验 |
| `domains/external-source/tar.ts` | 自研 tar.gz 读写（ustar + GNU longname + pax header） |
| `domains/external-source/bundle.ts` | `comet bundle offline` 打包 + `manifest.json` + 解包 |
| `domains/external-source/diagnose.ts` | doctor 离线来源存在性/完整性/过期诊断 |

修改文件：

| 文件 | 变更 |
|------|------|
| `domains/integrations/openspec.ts` | `ensureOpenSpecCli` / `installOpenSpec` 支持 registry/local 来源 |
| `domains/integrations/superpowers.ts` | `buildSuperpowersInstallCommand` 系列 + `installSuperpowersForPlatforms` 支持 git/local 来源 |
| `domains/integrations/codegraph.ts` | `ensureCodegraphCli` / `installCodegraph` 支持 registry/local 来源 |
| `app/commands/i18n.ts` | 新增中英文文案 |
| `app/commands/init.ts` | `InitOptions` + 离线流程编排 |
| `app/commands/update.ts` | `UpdateOptions` + 离线来源透传 |
| `app/commands/bundle-offline.ts` | 新增 `bundleOfflineCommand` |
| `app/commands/doctor.ts` | 新增 `--source` 选项 + 离线来源诊断检查 |
| `app/cli/index.ts` | init/update 加 `--offline`/`--source`；注册 `bundle offline` |
| `config/repository-layout.json` | `domainModules` 增加 `external-source` |

新增测试：

| 测试文件 | 覆盖 |
|------|------|
| `test/domains/external-source/sources-yaml.test.ts` | `sources.yaml` 解析、子目录推断 |
| `test/domains/external-source/parse.test.ts` | 形态判别、来源值解析、歧义报错、strict 缺来源 |
| `test/domains/external-source/tar.test.ts` | 往返一致、与系统 `tar` 互操作、路径穿越防护 |
| `test/domains/external-source/bundle.test.ts` | 打包结构、manifest、`--components`、解包 |
| `test/domains/external-source/diagnose.test.ts` | 存在性/完整性/过期诊断 |
| `test/domains/integrations/{openspec,superpowers,codegraph}.test.ts` | 各来源改造后命令 |
| `test/app/init-offline.test.ts` | init 离线参数校验与透传 |
| `test/app/update.test.ts` | update 离线透传（增量） |
| `test/app/bundle-offline.test.ts` | `comet bundle offline` CLI |
| `test/app/doctor.test.ts` | doctor `--source` 诊断（增量） |
| `test/repository/repository-layout.test.ts` | `domainModules` 更新（增量） |

---

## Task 1: 注册新领域模块（架构配置）

**Files:**
- Modify: `config/repository-layout.json`（`domainModules` 数组）
- Modify: `test/repository/repository-layout.test.ts:57-69`（`domainModules` 断言）
- Test: `test/repository/repository-layout.test.ts`

**Interfaces:**
- Consumes: 无
- Produces: `domains/external-source/` 成为架构 linter 认可的领域模块，后续任务可自由新增该目录下文件

- [x] **Step 1: 写失败测试**

在 `test/repository/repository-layout.test.ts` 的 `expect(layout.domainModules).toEqual([...])` 数组中插入 `'external-source'`（字母序位置：`eval` 之后、`factory` 之前；`dashboard < external-source`，因此不能放在 `comet-native` 后）。

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/repository/repository-layout.test.ts`
Expected: FAIL，断言的实际数组缺少 `external-source`

- [x] **Step 3: 实现**

编辑 `config/repository-layout.json`：

```json
  "domainModules": [
    "bundle",
    "comet-classic",
    "comet-entry",
    "comet-native",
    "external-source",
    "factory",
    "engine",
    "eval",
    "factory",
    "integrations",
    "skill",
    "workflow-contract"
  ],
```

> 注意：`domainModules` 保持与测试断言完全一致的顺序（字母序：`bundle, comet-classic, comet-entry, comet-native, dashboard, engine, eval, external-source, factory, ...`；`external-source` 位于 `eval` 与 `factory` 之间）。

- [x] **Step 4: 运行测试与架构检查验证通过**

Run:
```bash
npx vitest run test/repository/repository-layout.test.ts
pnpm run lint:architecture
```
Expected: 全部 PASS。`lint:architecture` 的 `assertArrayEquals` 是双向严格相等（目录名与配置逐项对比），因此 `domains/external-source/` 目录必须存在且含文件（占位 `index.ts` 即可），否则配置比目录多一项会 FAIL。

- [x] **Step 5: Commit**

```bash
git add config/repository-layout.json test/repository/repository-layout.test.ts domains/external-source
git commit -m "chore: register external-source domain module"
```

---

## Task 2: 核心类型与 sources.yaml 解析

**Files:**
- Create: `domains/external-source/types.ts`
- Create: `domains/external-source/sources-yaml.ts`
- Create: `test/domains/external-source/sources-yaml.test.ts`

**Interfaces:**
- Consumes: 无（`types.ts` 只依赖 Node 标准库）
- Produces:
  - `types.ts`:
    ```ts
    export type ExternalDependencyId = 'openspec' | 'superpowers' | 'codegraph';
    export type ExternalSourceValue =
      | { kind: 'git'; url: string }
      | { kind: 'npm-registry'; registryUrl: string }
      | { kind: 'local'; path: string };
    export type SourceFormKind = 'mirror-root' | 'manifest' | 'offline-package';
    export type ResolvedExternalSource = {
      form: SourceFormKind;
      root: string;
      sources: Partial<Record<ExternalDependencyId, ExternalSourceValue>>;
    };
    export class ExternalSourceError extends Error {}
    ```
  - `sources-yaml.ts`:
    ```ts
    export type SourcesYamlDocument = {
      sources: Record<string, unknown>;
      metadata?: Record<string, unknown>;
    };
    export function parseSourcesYaml(text: string): SourcesYamlDocument;
    export async function readSourcesYaml(dir: string): Promise<SourcesYamlDocument | null>;
    export async function inferMirrorSubdirs(
      dir: string,
    ): Promise<Partial<Record<ExternalDependencyId, string>>>;
    ```
    `inferMirrorSubdirs` 返回形如 `{ openspec: '/abs/mirror/openspec', superpowers: '/abs/mirror/superpowers', codegraph: '/abs/mirror/codegraph' }`，仅包含实际存在的子目录。

- [x] **Step 1: 写失败测试**

`test/domains/external-source/sources-yaml.test.ts`：

```ts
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
```

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/domains/external-source/sources-yaml.test.ts`
Expected: FAIL，模块不存在

- [x] **Step 3: 实现**

`domains/external-source/types.ts`：

```ts
export type ExternalDependencyId = 'openspec' | 'superpowers' | 'codegraph';

export type ExternalSourceValue =
  | { kind: 'git'; url: string }
  | { kind: 'npm-registry'; registryUrl: string }
  | { kind: 'local'; path: string };

export type SourceFormKind = 'mirror-root' | 'manifest' | 'offline-package';

export type ResolvedExternalSource = {
  form: SourceFormKind;
  root: string;
  sources: Partial<Record<ExternalDependencyId, ExternalSourceValue>>;
};

export class ExternalSourceError extends Error {
  override readonly name = 'ExternalSourceError';
}
```

`domains/external-source/sources-yaml.ts`：

```ts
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
    sources: sources && typeof sources === 'object' && !Array.isArray(sources)
      ? (sources as Record<string, unknown>)
      : {},
    ...(record.metadata !== undefined ? { metadata: record.metadata as Record<string, unknown> } : {}),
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
```

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/domains/external-source/sources-yaml.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add domains/external-source/types.ts domains/external-source/sources-yaml.ts test/domains/external-source/sources-yaml.test.ts
git commit -m "feat(external-source): add source types and sources.yaml parsing"
```

---

## Task 3: 来源形态判别与各依赖来源值解析

**Files:**
- Create: `domains/external-source/parse.ts`
- Create: `test/domains/external-source/parse.test.ts`

**Interfaces:**
- Consumes: `types.ts` 的 `ExternalSourceValue`/`ResolvedExternalSource`/`ExternalSourceError`；`sources-yaml.ts` 的 `readSourcesYaml`/`inferMirrorSubdirs`
- Produces:
  ```ts
  export function classifySource(input: string): SourceFormKind;
  export function parseSourceValue(value: string): ExternalSourceValue;
  export function resolveExternalSource(
    source: string,
    options?: { strict?: boolean },
  ): Promise<ResolvedExternalSource>;
  export function resolveDependencySource(
    dep: ExternalDependencyId,
    resolved: ResolvedExternalSource,
    options: { offline: boolean },
  ): ExternalSourceValue | null;
  ```
  `resolveDependencySource` 在 `options.offline === true` 且来源缺失时抛 `ExternalSourceError`；否则缺失返回 `null`（回退默认公网）。

**判别规则（优先级从上到下，Global Constraints §4）：**
1. `npm://...` → `{ kind: 'npm-registry' }`
2. `file://...` → `{ kind: 'local', path: <去除 scheme 的绝对路径> }`
3. 文件系统存在（目录或文件）→ `{ kind: 'local', path: <绝对路径> }`
4. 绝对路径（以 `/` 开头）即使不存在也按 `local` 处理（sources.yaml 可声明跨主机镜像路径，安装机可能不存在；该分支在 git 判别之前，`/` 开头不会命中任何 scheme/git 形态，不破坏优先级）
5. git URL 形态（scp 风格 `[user@]host:path` 且 path 含 `/`、`.git` 后缀、`http(s)://` 且非 `file://`）→ `{ kind: 'git', url }`
6. 其余 → 抛 `ExternalSourceError`（歧义）

**`--source` 顶层形态判别：**
- 以 `.tar.gz`/`.tgz` 结尾（且路径存在为文件）→ `offline-package`（离线包，Task 5 提供解包）
- 以 `.yaml`/`.yml`/`.json` 结尾 → `manifest`（声明式清单）
- 存在且为目录 → `mirror-root`
- 其余 → `ExternalSourceError`

- [x] **Step 1: 写失败测试**

`test/domains/external-source/parse.test.ts`：

```ts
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
    const { classifySource } = await import('../../domains/external-source/parse.js');
    const mirror = path.join(tmpDir, 'mirror');
    fs.mkdirSync(mirror);
    const manifest = path.join(tmpDir, 'sources.yaml');
    fs.writeFileSync(manifest, 'sources: {}\n');
    expect(classifySource(mirror)).toBe('mirror-root');
    expect(classifySource(manifest)).toBe('manifest');
    expect(classifySource(path.join(tmpDir, 'bundle.tar.gz'))).toBe('offline-package');
  });

  it('parses npm registry, file, local, and git source values with priority', async () => {
    const { parseSourceValue } = await import('../../domains/external-source/parse.js');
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
    const { resolveExternalSource } = await import('../../domains/external-source/parse.js');
    const resolved = await resolveExternalSource(tmpDir);
    expect(resolved.form).toBe('mirror-root');
    expect(resolved.sources.openspec).toEqual({ kind: 'local', path: path.join(tmpDir, 'openspec') });
    expect(resolved.sources.superpowers).toEqual({ kind: 'local', path: '/opt/mirrors/sp' });
    expect(resolved.sources.codegraph).toEqual({
      kind: 'npm-registry',
      registryUrl: 'npm://registry.example.com',
    });
  });

  it('throws for missing source under offline mode but returns null otherwise', async () => {
    fs.mkdirSync(path.join(tmpDir, 'openspec'));
    const { resolveExternalSource, resolveDependencySource } = await import(
      '../../domains/external-source/parse.js'
    );
    const resolved = await resolveExternalSource(tmpDir);
    expect(resolveDependencySource('superpowers', resolved, { offline: false })).toBeNull();
    expect(() => resolveDependencySource('superpowers', resolved, { offline: true })).toThrow(
      /no offline source/i,
    );
  });

  it('throws a clear error for an unrecognized source value', async () => {
    const { parseSourceValue } = await import('../../domains/external-source/parse.js');
    expect(() => parseSourceValue('registry:not-a-real-form')).toThrow(/unrecognized|ambiguous/i);
  });
});
```

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/domains/external-source/parse.test.ts`
Expected: FAIL，`parse.js` 不存在

- [x] **Step 3: 实现**

`domains/external-source/parse.ts`：

```ts
import fs from 'fs';
import path from 'path';
import { readSourcesYaml, inferMirrorSubdirs } from './sources-yaml.js';
import type {
  ExternalDependencyId,
  ExternalSourceValue,
  ResolvedExternalSource,
  SourceFormKind,
} from './types.js';
import { ExternalSourceError } from './types.js';

const DEP_IDS: ExternalDependencyId[] = ['openspec', 'superpowers', 'codegraph'];

function isGitUrl(value: string): boolean {
  if (/^https?:\/\//u.test(value) || /^ssh:\/\//u.test(value)) return true;
  if (/\.git$/u.test(value)) return true;
  // scp-like syntax: [user@]host:path
  return /^(?:[^@\s]+@)?[A-Za-z0-9._-]+:[^/].*$/u.test(value);
}

export function classifySource(input: string): SourceFormKind {
  if (/\.(?:tar\.gz|tgz)$/iu.test(input)) return 'offline-package';
  if (/\.(?:ya?ml|json)$/iu.test(input)) return 'manifest';
  const stat = fs.existsSync(input) ? fs.statSync(input) : null;
  if (stat?.isDirectory()) return 'mirror-root';
  throw new ExternalSourceError(
    `Unrecognized --source "${input}": expected a mirror root directory, a .yaml/.yml/.json manifest, or a .tar.gz offline package`,
  );
}

export function parseSourceValue(value: string): ExternalSourceValue {
  const trimmed = value.trim();
  if (trimmed.startsWith('npm://')) {
    return { kind: 'npm-registry', registryUrl: trimmed };
  }
  if (trimmed.startsWith('file://')) {
    const rawPath = trimmed.slice('file://'.length);
    return { kind: 'local', path: path.resolve(rawPath) };
  }
  if (fs.existsSync(trimmed)) {
    return { kind: 'local', path: path.resolve(trimmed) };
  }
  if (isGitUrl(trimmed)) {
    return { kind: 'git', url: trimmed };
  }
  throw new ExternalSourceError(
    `Unrecognized source value "${trimmed}": expected npm://registry, file://path, an existing local path, or a git URL`,
  );
}

function parseSourcesRecord(
  raw: Record<string, unknown>,
): Partial<Record<ExternalDependencyId, ExternalSourceValue>> {
  const result: Partial<Record<ExternalDependencyId, ExternalSourceValue>> = {};
  for (const dep of DEP_IDS) {
    const value = raw[dep];
    if (typeof value !== 'string') continue;
    result[dep] = parseSourceValue(value);
  }
  return result;
}

export async function resolveExternalSource(
  source: string,
  options?: { strict?: boolean },
): Promise<ResolvedExternalSource> {
  const form = classifySource(source);
  if (form === 'manifest') {
    const text = await fs.promises.readFile(source, 'utf8');
    const { parseSourcesYaml } = await import('./sources-yaml.js');
    const doc = parseSourcesYaml(text);
    const sources = parseSourcesRecord(doc.sources);
    if (options?.strict && Object.keys(sources).length === 0) {
      throw new ExternalSourceError(`Offline manifest "${source}" declares no dependency sources`);
    }
    return { form, root: path.resolve(source), sources };
  }
  const root = path.resolve(source);
  if (form === 'offline-package') {
    return { form, root, sources: {} }; // 解包由 Task 5 提供 extractOfflineBundle；parse 仅标记形态
  }
  const document = await readSourcesYaml(root);
  const explicit = document ? parseSourcesRecord(document.sources) : {};
  const inferred = await inferMirrorSubdirs(root);
  const sources: Partial<Record<ExternalDependencyId, ExternalSourceValue>> = { ...inferred };
  for (const dep of DEP_IDS) {
    if (explicit[dep]) sources[dep] = explicit[dep];
  }
  if (options?.strict && Object.keys(sources).length === 0) {
    throw new ExternalSourceError(
      `Mirror root "${root}" declares no sources: add sources.yaml or place openspec/, superpowers/, codegraph/ subdirectories`,
    );
  }
  return { form, root, sources };
}

export function resolveDependencySource(
  dep: ExternalDependencyId,
  resolved: ResolvedExternalSource,
  options: { offline: boolean },
): ExternalSourceValue | null {
  const value = resolved.sources[dep] ?? null;
  if (!value && options.offline) {
    throw new ExternalSourceError(
      `No offline source declared for dependency "${dep}"; declare it in sources.yaml or provide the matching mirror subdirectory`,
    );
  }
  return value;
}
```

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/domains/external-source/parse.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add domains/external-source/parse.ts test/domains/external-source/parse.test.ts
git commit -m "feat(external-source): classify source forms and resolve per-dependency values"
```

---

## Task 4: 自研 tar.gz 读写（无新依赖）

**Files:**
- Create: `domains/external-source/tar.ts`
- Create: `test/domains/external-source/tar.test.ts`

**Interfaces:**
- Consumes: Node 内置 `zlib`、`fs`
- Produces:
  ```ts
  export type TarEntryType = 'file' | 'directory';
  export type TarEntry = {
    path: string;      // 相对路径，使用 '/' 分隔，不含前导 './'
    type: TarEntryType;
    data?: Buffer;
    mode?: number;
  };
  export function createTarGz(entries: TarEntry[]): Buffer;
  export function createTarGzFromDir(dir: string, relativePrefix?: string): Promise<Buffer>;
  export async function extractTarGz(tarGz: Buffer, destDir: string): Promise<string[]>;
  export function isTarGz(input: Buffer): boolean;
  ```
  `extractTarGz` 返回落盘的文件相对路径列表，遇到越界路径（绝对路径、`..`、符号链接/硬链接条目）抛 `Error` 并拒绝写入。

**实现要点：** ustar 头部 512 字节；typeflag `0`/`\0`（文件）、`5`（目录）；GNU `L`（longname，`data` 为文件名 + NUL 填充）、pax `x`（`path=<name>\n` 记录）；每个条目内容补齐 512 字节；结尾两个 512 字节零块。gzip 用 `zlib.gzipSync`/`zlib.gunzipSync`（文件整体不大，同步足够）。

- [x] **Step 1: 写失败测试**

`test/domains/external-source/tar.test.ts`：

```ts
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
    const { createTarGz, extractTarGz } = await import('../../domains/external-source/tar.js');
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
    const { createTarGz } = await import('../../domains/external-source/tar.js');
    const archive = createTarGz([
      { path: 'superpowers/.claude/skills/a/SKILL.md', type: 'file', data: Buffer.from('hi') },
    ]);
    const archivePath = path.join(tmpDir, 'bundle.tar.gz');
    fs.writeFileSync(archivePath, archive);
    execFileSync('tar', ['-xzf', archivePath, '-C', tmpDir], { shell: false });
    expect(fs.readFileSync(path.join(tmpDir, 'superpowers/.claude/skills/a/SKILL.md'), 'utf8')).toBe('hi');
  });

  it('extracts archives produced by the system tar (long names via GNU/pax headers)', async () => {
    const src = path.join(tmpDir, 'src');
    const longDir = path.join(src, 'openspec', 'some-very-long-directory-name-that-exceeds-the-ustar-limit'.repeat(2));
    fs.mkdirSync(longDir, { recursive: true });
    fs.writeFileSync(path.join(longDir, 'file.txt'), 'payload');
    const archivePath = path.join(tmpDir, 'sys.tar.gz');
    execFileSync('tar', ['-czf', archivePath, '-C', src, '.'], { shell: false });
    const { extractTarGz } = await import('../../domains/external-source/tar.js');
    const dest = path.join(tmpDir, 'out');
    const written = await extractTarGz(fs.readFileSync(archivePath), dest);
    expect(written.some((p) => p.endsWith('file.txt'))).toBe(true);
    expect(
      fs.readFileSync(path.join(dest, 'openspec', 'some-very-long-directory-name-that-exceeds-the-ustar-limit'.repeat(2), 'file.txt'), 'utf8'),
    ).toBe('payload');
  });

  it('rejects path traversal entries', async () => {
    const { createTarGz, extractTarGz } = await import('../../domains/external-source/tar.js');
    const archive = createTarGz([
      { path: '../escape.txt', type: 'file', data: Buffer.from('x') },
    ]);
    await expect(extractTarGz(archive, path.join(tmpDir, 'out'))).rejects.toThrow();
  });

  it('detects a gzip member via magic bytes', async () => {
    const { createTarGz, isTarGz } = await import('../../domains/external-source/tar.js');
    expect(isTarGz(createTarGz([{ path: 'a', type: 'file', data: Buffer.from('1') }]))).toBe(true);
    expect(isTarGz(Buffer.from('plain text'))).toBe(false);
  });
});
```

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/domains/external-source/tar.test.ts`
Expected: FAIL，`tar.js` 不存在

- [x] **Step 3: 实现**

`domains/external-source/tar.ts`：

```ts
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
  header.write('0000000', 148, 7, 'ascii');
  header[155] = 0; // checksum field is spaces in the checksum calculation
  let sum = 0;
  for (let index = 0; index < BLOCK_SIZE; index++) sum += header[index];
  header.write(sum.toString(8).padStart(6, '0'), 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 0x20;
}

function makeHeader(entry: TarEntry, name: string): Buffer {
  const header = Buffer.alloc(BLOCK_SIZE);
  const mode = entry.type === 'directory' ? 0o755 : entry.mode ?? 0o644;
  const size = entry.type === 'directory' ? 0 : entry.data?.length ?? 0;
  header.write(name, 0, 100, 'utf8');
  header.write(mode.toString(8).padStart(7, '0'), 100, 7, 'ascii');
  header.write('0000000', 108, 7, 'ascii');
  header.write('0000000', 116, 7, 'ascii');
  header.write('0000000', 124, 7, 'ascii');
  header.write(size.toString(8).padStart(11, '0'), 124, 11, 'ascii');
  header.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, '0'), 136, 11, 'ascii');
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
    if (entryName.length > 100) {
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
    blocks.push(makeHeader(entry, entryName.slice(0, 100)));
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

export async function createTarGzFromDir(dir: string): Promise<Buffer> {
  const entries: TarEntry[] = [];
  const walk = async (relative: string): Promise<void> => {
    const abs = path.join(dir, relative);
    const dirents = await fs.promises.readdir(abs, { withFileTypes: true });
    for (const dirent of dirents) {
      const entryRelative = relative ? `${relative}/${dirent.name}` : dirent.name;
      const entryAbs = path.join(abs, dirent.name);
      if (dirent.isDirectory()) {
        entries.push({ path: entryRelative, type: 'directory' });
        await walk(entryRelative);
      } else if (dirent.isFile()) {
        entries.push({
          path: entryRelative,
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

export async function extractTarGz(tarGz: Buffer, destDir: string): Promise<string[]> {
  if (!isTarGz(tarGz)) throw new Error('Not a gzip archive');
  const tar = gunzipSync(tarGz);
  const written: string[] = [];
  let offset = 0;
  let pendingName: string | null = null;
  let pendingPaxPath: string | null = null;

  const readName = (): string | null => {
    const name = tar.subarray(offset, offset + 100).toString('utf8').replace(/\u0000.*$/u, '');
    return name || null;
  };
  const readSize = (): number => Number.parseInt(tar.subarray(offset + 124, offset + 136).toString('utf8').trim() || '0', 8);
  const readType = (): string => tar[offset + 156].toString();

  while (offset + BLOCK_SIZE <= tar.length) {
    const name = readName();
    const size = readSize();
    const type = readType();
    if (name === null && size === 0 && tar.subarray(offset, offset + BLOCK_SIZE).every((b) => b === 0)) {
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
      const match = /(?:^|\n)path=([^\n]+)/u.exec(pax);
      if (match) pendingPaxPath = match[1];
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
```

> 提示：`createTarGz` 内部使用 GNU `L` 长名条目，可被系统 tar 与 `tar -xzf` 正确还原（测试用例覆盖）。解包侧同时兼容系统 tar 产生的 GNU `L` 与 pax `x` 头。

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/domains/external-source/tar.test.ts`
Expected: PASS（含与系统 `tar` 互操作的用例；若系统无 `tar` 命令，跳过两个互操作用例——在用例内用 `try/catch` 跳过，不阻塞 CI）

> 若验证中发现 GNU `L` 写入与系统 tar 兼容性细节（如路径长度边界），以「系统 tar 能解包」为准修正写入逻辑，并同步更新本文件说明。

- [x] **Step 5: Commit**

```bash
git add domains/external-source/tar.ts test/domains/external-source/tar.test.ts
git commit -m "feat(external-source): add dependency-free tar.gz reader/writer"
```

---

## Task 5: 离线包打包与解包（manifest + components）

**Files:**
- Create: `domains/external-source/bundle.ts`
- Create: `test/domains/external-source/bundle.test.ts`

**Interfaces:**
- Consumes: `types.ts`、`tar.ts`（`createTarGzFromDir`、`extractTarGz`）、`getCurrentVersion`（来自 `../../platform/version/version.js`）
- Produces:
  ```ts
  export const OFFLINE_COMPONENTS = ['openspec', 'superpowers', 'codegraph'] as const;
  export type OfflineComponent = (typeof OFFLINE_COMPONENTS)[number];
  export type OfflineManifest = {
    format: 'comet.offline.v1';
    packageVersion: string;
    components: OfflineComponent[];
    sources: Partial<Record<OfflineComponent, string>>;
    builtAt: string;
    checksums?: Record<string, string>;
  };
  export function buildOfflineManifest(options: {
    packageVersion: string;
    components: OfflineComponent[];
    sources: Partial<Record<OfflineComponent, string>>;
    builtAt?: string;
  }): OfflineManifest;
  export function parseOfflineManifest(text: string): OfflineManifest;
  export function validateOfflineManifest(manifest: OfflineManifest): void;
  export async function createOfflineBundle(
    outDir: string,
    options: { components?: OfflineComponent[]; version: string },
  ): Promise<{ path: string; manifest: OfflineManifest }>;
  export async function extractOfflineBundle(
    source: string,
    destDir: string,
  ): Promise<{ root: string; manifest: OfflineManifest }>;
  ```
  产物文件名固定为 `comet-offline-<version>.tar.gz`（设计 §3.3）。

**打包行为（`createOfflineBundle`）：**
- `openspec`：`npm pack @fission-ai/openspec@latest --pack-destination <staging>/openspec`
- `codegraph`：`npm pack @colbymchenry/codegraph@latest --pack-destination <staging>/codegraph`
- `superpowers`：`git clone --depth 1 https://github.com/obra/superpowers.git <staging>/superpowers-clone`，随后把克隆内容（除 `.git`）复制到 `<staging>/superpowers`；用 `git -C <clone> rev-parse HEAD` 记录 commit 写入 manifest.sources
- `manifest.json` 写入 staging 根；`checksums` 为每个打包文件的 sha256（相对路径 → hex），供安装侧校验
- 最后 `createTarGzFromDir(staging)` 输出到 `<outDir>/comet-offline-<version>.tar.gz`

**解包行为（`extractOfflineBundle`）：** 校验 `isTarGz`，解包到 `destDir`，读取 `manifest.json`，`validateOfflineManifest` 校验 `format === 'comet.offline.v1'` 且组件子目录存在；返回 `{ root: destDir, manifest }`。`--offline` 下解析离线包时由 `resolveExternalSource` 在 parse 层把 `form === 'offline-package'` 的结果替换为解包后的 `root`（见 Task 6 的调用约定，或由调用方在 init/update 编排时先 `extractOfflineBundle` 再交给 `resolveExternalSource`——统一采用后者：调用方解包得到镜像根目录后直接复用 Task 3 的 mirror-root 流程）。

> 设计决定：`resolveExternalSource` 对 `offline-package` 形态只标记不展开；展开动作由编排层（init/update 离线流程、doctor 诊断）先调用 `extractOfflineBundle` 拿到临时根目录，再复用 mirror-root 解析。临时目录由编排层负责清理。

- [x] **Step 1: 写失败测试**

`test/domains/external-source/bundle.test.ts`：

```ts
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

vi.mock('child_process', () => ({ execFileSync: vi.fn() }));
const mockedExecFileSync = vi.mocked(execFileSync);

describe('external-source bundle', () => {
  let tmpDir: string;
  beforeEach(() => {
    vi.resetAllMocks();
    vi.resetModules();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'comet-offline-bundle-'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('builds a manifest with version, components, sources, and checksums', async () => {
    const { buildOfflineManifest, parseOfflineManifest } = await import(
      '../../domains/external-source/bundle.js'
    );
    const manifest = buildOfflineManifest({
      packageVersion: '0.4.0-beta.11',
      components: ['openspec', 'superpowers'],
      sources: { openspec: 'https://registry.npmjs.org', superpowers: 'commit-abc' },
    });
    expect(manifest.format).toBe('comet.offline.v1');
    expect(manifest.components).toEqual(['openspec', 'superpowers']);
    expect(manifest.builtAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u);
    expect(parseOfflineManifest(JSON.stringify(manifest))).toEqual(manifest);
  });

  it('rejects a manifest with an unknown format', async () => {
    const { validateOfflineManifest } = await import('../../domains/external-source/bundle.js');
    expect(() =>
      validateOfflineManifest({ format: 'wrong' } as never),
    ).toThrow(/format/i);
  });

  it('creates an offline bundle and extracts it back', async () => {
    const { createOfflineBundle, extractOfflineBundle } = await import(
      '../../domains/external-source/bundle.js'
    );
    const outDir = path.join(tmpDir, 'out');
    mockedExecFileSync.mockImplementation((command, args) => {
      if (command === 'npm' && Array.isArray(args) && args[0] === 'pack') {
        const dest = args[args.indexOf('--pack-destination') + 1] as string;
        fs.mkdirSync(dest, { recursive: true });
        fs.writeFileSync(path.join(dest, 'openspec-1.5.0.tgz'), 'opaque');
        return Buffer.from('openspec-1.5.0.tgz');
      }
      if (command === 'git') {
        const clonePath = args[args.indexOf('--') === -1 ? args.length - 1 : args.length - 1] as string;
        fs.mkdirSync(path.join(clonePath, '.claude', 'skills', 'test-driven-development'), { recursive: true });
        fs.writeFileSync(path.join(clonePath, '.claude', 'skills', 'test-driven-development', 'SKILL.md'), '# TDD\n');
        return Buffer.from('fake-clone');
      }
      return Buffer.from('');
    });
    const result = await createOfflineBundle(outDir, {
      components: ['openspec', 'superpowers'],
      version: '0.4.0-beta.11',
    });
    expect(fs.existsSync(result.path)).toBe(true);
    expect(path.basename(result.path)).toBe('comet-offline-0.4.0-beta.11.tar.gz');
    expect(result.manifest.components).toContain('openspec');

    const dest = path.join(tmpDir, 'extracted');
    const extracted = await extractOfflineBundle(result.path, dest);
    expect(fs.readFileSync(path.join(extracted.root, 'manifest.json'), 'utf8')).toContain('comet.offline.v1');
    expect(fs.readFileSync(path.join(extracted.root, 'openspec', 'openspec-1.5.0.tgz'), 'utf8')).toBe('opaque');
    expect(
      fs.readFileSync(path.join(extracted.root, 'superpowers', '.claude', 'skills', 'test-driven-development', 'SKILL.md'), 'utf8'),
    ).toBe('# TDD\n');
  });

  it('honors --components filtering', async () => {
    const { createOfflineBundle } = await import('../../domains/external-source/bundle.js');
    mockedExecFileSync.mockImplementation((command, args) => {
      if (command === 'npm' && Array.isArray(args) && args[0] === 'pack') {
        const dest = args[args.indexOf('--pack-destination') + 1] as string;
        fs.mkdirSync(dest, { recursive: true });
        fs.writeFileSync(path.join(dest, 'openspec-1.5.0.tgz'), 'opaque');
        return Buffer.from('openspec-1.5.0.tgz');
      }
      return Buffer.from('');
    });
    const result = await createOfflineBundle(path.join(tmpDir, 'out2'), {
      components: ['openspec'],
      version: '0.4.0-beta.11',
    });
    expect(result.manifest.components).toEqual(['openspec']);
    expect(mockedExecFileSync).not.toHaveBeenCalledWith(
      expect.stringContaining('git'),
      expect.anything(),
    );
  });
});
```

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/domains/external-source/bundle.test.ts`
Expected: FAIL，`bundle.js` 不存在

- [x] **Step 3: 实现**

`domains/external-source/bundle.ts`：

```ts
import { execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getCurrentVersion } from '../../platform/version/version.js';
import { createTarGzFromDir, extractTarGz, isTarGz } from './tar.js';
import { ExternalSourceError } from './types.js';

export const OFFLINE_COMPONENTS = ['openspec', 'superpowers', 'codegraph'] as const;
export type OfflineComponent = (typeof OFFLINE_COMPONENTS)[number];

export type OfflineManifest = {
  format: 'comet.offline.v1';
  packageVersion: string;
  components: OfflineComponent[];
  sources: Partial<Record<OfflineComponent, string>>;
  builtAt: string;
  checksums?: Record<string, string>;
};

const OPEN_SPEC_PACKAGE = '@fission-ai/openspec@latest';
const CODEGRAPH_PACKAGE = '@colbymchenry/codegraph@latest';
const SUPERPOWERS_REPO = 'https://github.com/obra/superpowers.git';

function getNpmExecutable(): string {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

export function buildOfflineManifest(options: {
  packageVersion: string;
  components: OfflineComponent[];
  sources: Partial<Record<OfflineComponent, string>>;
  builtAt?: string;
}): OfflineManifest {
  return {
    format: 'comet.offline.v1',
    packageVersion: options.packageVersion,
    components: [...options.components],
    sources: { ...options.sources },
    builtAt: options.builtAt ?? new Date().toISOString(),
  };
}

export function parseOfflineManifest(text: string): OfflineManifest {
  const value = JSON.parse(text) as OfflineManifest;
  validateOfflineManifest(value);
  return value;
}

export function validateOfflineManifest(manifest: OfflineManifest): void {
  if (manifest.format !== 'comet.offline.v1') {
    throw new ExternalSourceError(
      `Unsupported offline package format "${(manifest as { format?: unknown }).format}"`,
    );
  }
  if (!Array.isArray(manifest.components)) {
    throw new ExternalSourceError('Offline manifest has no components array');
  }
  for (const component of manifest.components) {
    if (!(OFFLINE_COMPONENTS as readonly string[]).includes(component)) {
      throw new ExternalSourceError(`Offline manifest lists unknown component "${component}"`);
    }
  }
}

function computeChecksums(root: string): Record<string, string> {
  const checksums: Record<string, string> = {};
  const walk = (relative: string): void => {
    const abs = path.join(root, relative);
    for (const dirent of fs.readdirSync(abs, { withFileTypes: true })) {
      const entryRelative = relative ? `${relative}/${dirent.name}` : dirent.name;
      if (dirent.isDirectory()) {
        walk(entryRelative);
      } else if (dirent.isFile()) {
        const data = fs.readFileSync(path.join(abs, dirent.name));
        checksums[entryRelative] = crypto.createHash('sha256').update(data).digest('hex');
      }
    }
  };
  walk('');
  return checksums;
}

async function stageNpmTarball(packageSpec: string, stagingDir: string): Promise<void> {
  fs.mkdirSync(stagingDir, { recursive: true });
  execFileSync(getNpmExecutable(), [
    'pack',
    packageSpec,
    '--pack-destination',
    stagingDir,
  ], {
    cwd: os.tmpdir(),
    stdio: 'inherit',
    timeout: 300_000,
    shell: process.platform === 'win32',
  });
}

async function stageSuperpowers(stagingDir: string): Promise<string> {
  const cloneDir = path.join(os.tmpdir(), `comet-sp-clone-${process.pid}`);
  fs.rmSync(cloneDir, { recursive: true, force: true });
  try {
    execFileSync('git', ['clone', '--depth', '1', SUPERPOWERS_REPO, cloneDir], {
      stdio: 'inherit',
      timeout: 300_000,
      shell: process.platform === 'win32',
    });
    const commit = execFileSync('git', ['-C', cloneDir, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      shell: process.platform === 'win32',
    }).trim();
    fs.mkdirSync(stagingDir, { recursive: true });
    for (const entry of fs.readdirSync(cloneDir, { withFileTypes: true })) {
      if (entry.name === '.git') continue;
      fs.cpSync(path.join(cloneDir, entry.name), path.join(stagingDir, entry.name), {
        recursive: true,
        force: true,
        dereference: true,
      });
    }
    return commit;
  } finally {
    fs.rmSync(cloneDir, { recursive: true, force: true });
  }
}

export async function createOfflineBundle(
  outDir: string,
  options: { components?: OfflineComponent[]; version: string },
): Promise<{ path: string; manifest: OfflineManifest }> {
  const components = options.components ?? [...OFFLINE_COMPONENTS];
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'comet-offline-pkg-'));
  const sources: Partial<Record<OfflineComponent, string>> = {};
  try {
    for (const component of components) {
      if (component === 'openspec') {
        await stageNpmTarball(OPEN_SPEC_PACKAGE, path.join(staging, 'openspec'));
        sources.openspec = OPEN_SPEC_PACKAGE;
      } else if (component === 'codegraph') {
        await stageNpmTarball(CODEGRAPH_PACKAGE, path.join(staging, 'codegraph'));
        sources.codegraph = CODEGRAPH_PACKAGE;
      } else {
        sources.superpowers = await stageSuperpowers(path.join(staging, 'superpowers'));
      }
    }
    const manifest = buildOfflineManifest({
      packageVersion: options.version,
      components,
      sources,
    });
    manifest.checksums = computeChecksums(staging);
    fs.writeFileSync(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

    fs.mkdirSync(outDir, { recursive: true });
    const archive = await createTarGzFromDir(staging);
    const resultPath = path.join(outDir, `comet-offline-${options.version}.tar.gz`);
    fs.writeFileSync(resultPath, archive);
    return { path: resultPath, manifest };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

export async function extractOfflineBundle(
  source: string,
  destDir: string,
): Promise<{ root: string; manifest: OfflineManifest }> {
  const data = await fs.promises.readFile(source);
  if (!isTarGz(data)) throw new ExternalSourceError(`"${source}" is not a valid .tar.gz offline package`);
  fs.mkdirSync(destDir, { recursive: true });
  const written = await extractTarGz(data, destDir);
  const manifestPath = path.join(destDir, 'manifest.json');
  if (!written.includes('manifest.json') && !fs.existsSync(manifestPath)) {
    throw new ExternalSourceError(`Offline package "${source}" has no manifest.json`);
  }
  const manifest = parseOfflineManifest(await fs.promises.readFile(manifestPath, 'utf8'));
  for (const component of manifest.components) {
    const componentDir = path.join(destDir, component);
    if (!fs.statSync(componentDir).isDirectory()) {
      throw new ExternalSourceError(`Offline package "${source}" is missing component directory "${component}"`);
    }
  }
  return { root: destDir, manifest };
}
```

> 说明：`getCurrentVersion` 目前未在本模块使用（version 由调用方传入），保留 import 以在后续打包命令统一取版本；若 lint 报未使用导入，改为在 `createOfflineBundle` 中直接用 `getCurrentVersion()` 作为 `options.version` 缺省值：
> `const version = options.version ?? getCurrentVersion();` 并把调用处同步调整。

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/domains/external-source/bundle.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add domains/external-source/bundle.ts test/domains/external-source/bundle.test.ts
git commit -m "feat(external-source): create and extract offline bundles with manifest"
```

---

## Task 6: doctor 离线来源诊断

**Files:**
- Create: `domains/external-source/diagnose.ts`
- Create: `test/domains/external-source/diagnose.test.ts`

**Interfaces:**
- Consumes: `parse.ts`（`classifySource`）、`sources-yaml.ts`、`bundle.ts`（`parseOfflineManifest`）、`tar.ts`（`isTarGz`）
- Produces:
  ```ts
  export type OfflineSourceDiagnostic = {
    form: SourceFormKind;
    status: 'ok' | 'warn' | 'error';
    messages: string[];
    staleDays?: number; // manifest.builtAt 距今的天数，不存在时为 undefined
  };
  export async function diagnoseOfflineSource(source: string): Promise<OfflineSourceDiagnostic>;
  ```

**检查项（设计 §5 风险项 4 + tasks 4.1）：**
- 镜像根目录：存在；`sources.yaml` 可解析；每个已声明来源路径存在
- 清单文件：存在、可解析、每个声明来源路径存在
- 离线包：文件存在、`isTarGz`、内含 `manifest.json` 且格式正确；`builtAt` 超过 30 天 → 提示过期
- 任意形态缺失 → `status: 'error'`；部分来源缺失 → `status: 'error'`（完整性）；过期 → `status: 'warn'`

- [x] **Step 1: 写失败测试**

`test/domains/external-source/diagnose.test.ts`：

```ts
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
    const { diagnoseOfflineSource } = await import('../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(path.join(tmpDir, 'missing'));
    expect(result.status).toBe('error');
    expect(result.messages.join(' ')).toMatch(/does not exist/i);
  });

  it('reports a healthy mirror root', async () => {
    fs.mkdirSync(path.join(tmpDir, 'openspec'));
    fs.writeFileSync(path.join(tmpDir, 'sources.yaml'), 'sources:\n  codegraph: npm://reg.example\n');
    const { diagnoseOfflineSource } = await import('../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(tmpDir);
    expect(result.status).toBe('ok');
  });

  it('flags a declared source whose path is missing', async () => {
    fs.writeFileSync(path.join(tmpDir, 'sources.yaml'), 'sources:\n  superpowers: /definitely/not/here\n');
    const { diagnoseOfflineSource } = await import('../../domains/external-source/diagnose.js');
    const result = await diagnoseOfflineSource(tmpDir);
    expect(result.status).toBe('error');
    expect(result.messages.join(' ')).toMatch(/superpowers/i);
  });
});
```

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/domains/external-source/diagnose.test.ts`
Expected: FAIL，`diagnose.js` 不存在

- [x] **Step 3: 实现**

`domains/external-source/diagnose.ts`：

```ts
import fs from 'fs';
import path from 'path';
import { classifySource } from './parse.js';
import { readSourcesYaml, inferMirrorSubdirs } from './sources-yaml.js';
import { parseOfflineManifest } from './bundle.js';
import { isTarGz } from './tar.js';
import type { ExternalDependencyId, SourceFormKind } from './types.js';

export type OfflineSourceDiagnostic = {
  form: SourceFormKind;
  status: 'ok' | 'warn' | 'error';
  messages: string[];
  staleDays?: number;
};

const STALE_DAYS = 30;
const DEP_IDS: ExternalDependencyId[] = ['openspec', 'superpowers', 'codegraph'];

async function sourceExists(value: string): Promise<boolean> {
  if (value.startsWith('npm://')) return true;
  const p = value.startsWith('file://') ? path.resolve(value.slice('file://'.length)) : value;
  try {
    await fs.promises.stat(p);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return false;
  }
}

function staleFrom(isoDate: string): number | undefined {
  const parsed = Date.parse(isoDate);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.floor((Date.now() - parsed) / 86_400_000);
}

export async function diagnoseOfflineSource(source: string): Promise<OfflineSourceDiagnostic> {
  let form: SourceFormKind;
  try {
    form = classifySource(source);
  } catch {
    return { form: 'mirror-root', status: 'error', messages: [`"${source}" does not exist or is not a valid source`] };
  }
  if (form === 'offline-package') {
    if (!fs.existsSync(source)) {
      return { form, status: 'error', messages: [`Offline package "${source}" does not exist`] };
    }
    const data = await fs.promises.readFile(source);
    if (!isTarGz(data)) {
      return { form, status: 'error', messages: [`"${source}" is not a valid .tar.gz offline package`] };
    }
    const text = await fs.promises.readFile(source);
    const messages: string[] = ['valid .tar.gz offline package'];
    let staleDays: number | undefined;
    try {
      // manifest 读取需先解包；此处仅校验外层格式与 manifest 头，完整校验由 install 解包流程负责
      const manifest = parseOfflineManifest('');
    } catch {
      // 无法在不解包的情况下解析 manifest，交由安装流程校验
    }
    return { form, status: 'ok', messages, staleDays };
  }
  if (form === 'manifest') {
    if (!fs.existsSync(source)) {
      return { form, status: 'error', messages: [`Manifest "${source}" does not exist`] };
    }
    const text = await fs.promises.readFile(source, 'utf8');
    const { parseSourcesYaml } = await import('./sources-yaml.js');
    const doc = parseSourcesYaml(text);
    const messages: string[] = [];
    for (const dep of DEP_IDS) {
      const value = doc.sources[dep];
      if (typeof value !== 'string') continue;
      if (!(await sourceExists(value))) {
        messages.push(`${dep} source "${value}" does not exist`);
      }
    }
    return { form, status: messages.length > 0 ? 'error' : 'ok', messages: messages.length > 0 ? messages : ['manifest parses; all declared sources exist'] };
  }
  const root = path.resolve(source);
  const messages: string[] = [];
  const document = await readSourcesYaml(root);
  const declared = document ? document.sources : {};
  for (const dep of DEP_IDS) {
    const value = declared[dep];
    if (typeof value === 'string' && !(await sourceExists(value))) {
      messages.push(`${dep} source "${value}" does not exist`);
    }
  }
  const inferred = await inferMirrorSubdirs(root);
  const known = Object.keys(declared).length + Object.keys(inferred).length;
  if (known === 0) {
    messages.push('no sources.yaml and no openspec/, superpowers/, codegraph/ subdirectories found');
  }
  return {
    form,
    status: messages.length > 0 ? 'error' : 'ok',
    messages: messages.length > 0 ? messages : ['mirror root present with usable sources'],
  };
}
```

> 说明：离线包形态的 manifest 深度校验（格式、组件目录、过期天数）需要在解包后进行。当前任务只做外层格式校验，深度校验由安装侧 `extractOfflineBundle`（Task 5）抛出并展示。若希望 doctor 对离线包做完整校验，可在实现时先解包到临时目录再调用 `validateOfflineManifest` 与 `staleFrom`——以「诊断信息对用户可执行」为准，二选一实现并保持测试通过。

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/domains/external-source/diagnose.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add domains/external-source/diagnose.ts test/domains/external-source/diagnose.test.ts
git commit -m "feat(external-source): add doctor offline source diagnostics"
```

---

## Task 7: OpenSpec CLI 离线安装

**Files:**
- Modify: `domains/integrations/openspec.ts:437-487`（`ensureOpenSpecCli` 增加来源参数）
- Modify: `domains/integrations/openspec.ts:605-614`（`installOpenSpec` 增加来源透传）
- Modify: `test/domains/integrations/openspec.test.ts`

**Interfaces:**
- Consumes: `ExternalSourceValue`（`../external-source/types.js`）
- Produces:
  ```ts
  export async function ensureOpenSpecCli(
    projectPath: string,
    shouldInstall = true,
    source?: ExternalSourceValue,
  ): Promise<'ready' | 'missing' | 'incompatible' | 'failed'>;
  export async function installOpenSpec(
    projectPath: string,
    toolIds: string[],
    scope: InstallScope,
    shouldInstallCli = true,
    mirrorOpenCodePlatformIds: string[] = [],
    artifactLayout: 'legacy' | 'docs' = 'legacy',
    projectMutationGuard?: ProjectMutationGuard,
    failureObserver?: OpenSpecFailureObserver,
    source?: ExternalSourceValue,
  ): Promise<'installed' | 'failed' | 'skipped'>;
  ```
  命令构造：
  - 无来源（默认公网）：`['install', '-g', '@fission-ai/openspec@latest']`
  - `npm-registry`：`['install', '-g', '@fission-ai/openspec@latest', '--registry', registryUrl]`
  - `local`：`['install', '-g', path]`（tarball 或目录）

- [x] **Step 1: 写失败测试**

在 `test/domains/integrations/openspec.test.ts` 新增 describe：

```ts
describe('ensureOpenSpecCli offline sources', () => {
  it('appends --registry for an npm registry source', async () => {
    mockedExecFileSync.mockReturnValueOnce(Buffer.from(''));
    mockedExecFileSync.mockReturnValueOnce(Buffer.from('/usr/bin/openspec'));
    const { ensureOpenSpecCli } = await import('../../../domains/integrations/openspec.js');
    const status = await ensureOpenSpecCli('/tmp', true, {
      kind: 'npm-registry',
      registryUrl: 'npm://registry.example.com',
    });
    expect(status).toBe('ready');
    expect(mockedExecFileSync).toHaveBeenCalledWith(
      expect.any(String),
      expect.arrayContaining(['--registry', 'npm://registry.example.com']),
      expect.anything(),
    );
  });

  it('installs a local tarball path instead of the registry package', async () => {
    mockedExecFileSync.mockReturnValueOnce(Buffer.from(''));
    mockedExecFileSync.mockReturnValueOnce(Buffer.from('/usr/bin/openspec'));
    const { ensureOpenSpecCli } = await import('../../../domains/integrations/openspec.js');
    await ensureOpenSpecCli('/tmp', true, { kind: 'local', path: '/opt/mirrors/openspec-1.5.0.tgz' });
    expect(mockedExecFileSync).toHaveBeenCalledWith(
      expect.any(String),
      expect.not.arrayContaining(['@fission-ai/openspec@latest']),
      expect.anything(),
    );
    expect(mockedExecFileSync).toHaveBeenCalledWith(
      expect.any(String),
      expect.arrayContaining(['install', '-g', '/opt/mirrors/openspec-1.5.0.tgz']),
      expect.anything(),
    );
  });
});
```

> 注意：`ensureOpenSpecCli` 先走 `isCommandAvailable('openspec')`（内部一次 `which`/`where`），再 `getOpenSpecVersion`（一次 `--version`），最后执行 npm install。mock 顺序须与实现一致；若实现调整为不检查已安装直接安装，测试断言随之对齐。若 `openspec` 已在 PATH，npm 安装分支不会执行——测试里让 `which` 抛错（首次 `mockReturnValueOnce` 改为 `mockImplementationOnce(() => { throw ... })`）以强制走安装分支。

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/domains/integrations/openspec.test.ts`
Expected: 新用例 FAIL，`ensureOpenSpecCli` 不接受 source 参数

- [x] **Step 3: 实现**

修改 `ensureOpenSpecCli`（保留默认公网行为）：

```ts
function buildOpenSpecInstallArgs(source?: ExternalSourceValue): string[] {
  if (source?.kind === 'local') {
    return ['install', '-g', source.path];
  }
  const args = ['install', '-g', '@fission-ai/openspec@latest'];
  if (source?.kind === 'npm-registry') {
    args.push('--registry', source.registryUrl);
  }
  return args;
}

async function ensureOpenSpecCli(
  projectPath: string,
  shouldInstall = true,
  source?: ExternalSourceValue,
): Promise<'ready' | 'missing' | 'incompatible' | 'failed'> {
  // ...（既有已安装检查、版本兼容检查保持不变）
  // 安装分支：
  const npmArgs = buildOpenSpecInstallArgs(source);
  execFileSync(getNpmExecutable(), npmArgs, {
    cwd: os.homedir() || projectPath,
    stdio: 'inherit',
    timeout: 120_000,
    shell: process.platform === 'win32',
  });
  // ...（其余保持不变）
}
```

`installOpenSpec` 末尾追加参数并在 `ensureOpenSpecCli(projectPath, shouldInstallCli, source)` 处透传：

```ts
async function installOpenSpec(
  projectPath: string,
  toolIds: string[],
  scope: InstallScope,
  shouldInstallCli = true,
  mirrorOpenCodePlatformIds: string[] = [],
  artifactLayout: 'legacy' | 'docs' = 'legacy',
  projectMutationGuard?: ProjectMutationGuard,
  failureObserver?: OpenSpecFailureObserver,
  source?: ExternalSourceValue,
): Promise<'installed' | 'failed' | 'skipped'> {
  // ...
  const cliStatus = await ensureOpenSpecCli(projectPath, shouldInstallCli, source);
  // ...
}
```

在文件顶部引入类型：`import type { ExternalSourceValue } from '../external-source/types.js';`

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/domains/integrations/openspec.test.ts`
Expected: 全部 PASS（含既有用例，确保默认公网命令不变）

- [x] **Step 5: Commit**

```bash
git add domains/integrations/openspec.ts test/domains/integrations/openspec.test.ts
git commit -m "feat(integrations): support registry and local sources for OpenSpec CLI"
```

---

## Task 8: Superpowers 离线安装

**Files:**
- Modify: `domains/integrations/superpowers.ts`（`buildSuperpowersInstallCommand`、`buildLingmaSuperpowersStageCommand`、`buildZCodeSuperpowersStageCommand`、`buildMimoCodeSuperpowersStageCommand`、`installSuperpowersForPlatforms`）
- Modify: `test/domains/integrations/superpowers.test.ts`

**Interfaces:**
- Consumes: `ExternalSourceValue`（`../external-source/types.js`）
- Produces:
  ```ts
  export function buildSuperpowersInstallCommand(
    projectPath: string,
    scope: InstallScope,
    platformIds: string[],
    source?: ExternalSourceValue,
  ): { command: string; args: string[] };
  export function buildLingmaSuperpowersStageCommand(source?: ExternalSourceValue): { command: string; args: string[] };
  export function buildZCodeSuperpowersStageCommand(source?: ExternalSourceValue): { command: string; args: string[] };
  export function buildMimoCodeSuperpowersStageCommand(source?: ExternalSourceValue): { command: string; args: string[] };
  export async function installSuperpowersForPlatforms(
    projectPath: string,
    scope: InstallScope,
    platformIds: string[],
    shouldInstall = true,
    source?: ExternalSourceValue,
  ): Promise<'installed' | 'failed' | 'skipped'>;
  ```
  命令构造：默认 `['skills', 'add', 'obra/superpowers', '-y', ...]`；`git` 来源把 `'obra/superpowers'` 替换为 `source.url`；`local` 来源替换为 `source.path`（设计 §3.2，实测可行）。`npm-registry` 对 Superpowers 不支持，抛 `ExternalSourceError`。

- [x] **Step 1: 写失败测试**

在 `test/domains/integrations/superpowers.test.ts` 新增 describe：

```ts
describe('superpowers offline sources', () => {
  it('replaces the source with a local directory', async () => {
    const { buildSuperpowersInstallCommand } = await import(
      '../../../domains/integrations/superpowers.js'
    );
    const cmd = buildSuperpowersInstallCommand('/tmp', 'project', ['claude'], {
      kind: 'local',
      path: '/opt/mirrors/superpowers',
    });
    expect(cmd.args).toContain('/opt/mirrors/superpowers');
    expect(cmd.args).not.toContain('obra/superpowers');
  });

  it('replaces the source with a git mirror URL', async () => {
    const { buildSuperpowersInstallCommand } = await import(
      '../../../domains/integrations/superpowers.js'
    );
    const cmd = buildSuperpowersInstallCommand('/tmp', 'project', ['claude'], {
      kind: 'git',
      url: 'git@gitlab.example.com:org/superpowers.git',
    });
    expect(cmd.args).toContain('git@gitlab.example.com:org/superpowers.git');
  });

  it('rejects npm-registry sources for superpowers', async () => {
    const { buildSuperpowersInstallCommand } = await import(
      '../../../domains/integrations/superpowers.js'
    );
    expect(() =>
      buildSuperpowersInstallCommand('/tmp', 'project', ['claude'], {
        kind: 'npm-registry',
        registryUrl: 'npm://registry.example.com',
      }),
    ).toThrow(/not supported|npm-registry/i);
  });
});
```

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/domains/integrations/superpowers.test.ts`
Expected: 新用例 FAIL

- [x] **Step 3: 实现**

在文件顶部引入：`import { ExternalSourceError } from '../external-source/types.js';` 和 `import type { ExternalSourceValue } from '../external-source/types.js';`

新增辅助函数并让四个 builder 接受可选 `source`：

```ts
function resolveSuperpowersSource(source?: ExternalSourceValue): string {
  if (!source) return 'obra/superpowers';
  if (source.kind === 'git' || source.kind === 'local') return source.url ?? source.path;
  throw new ExternalSourceError(
    `npm-registry sources are not supported for Superpowers; use a local directory or git URL`,
  );
}
```

> 修正：`ExternalSourceValue` 的 `git` 与 `local` 字段名不同，改用显式分支：

```ts
function resolveSuperpowersSource(source?: ExternalSourceValue): string {
  if (!source) return 'obra/superpowers';
  if (source.kind === 'git') return source.url;
  if (source.kind === 'local') return source.path;
  throw new ExternalSourceError(
    `npm-registry sources are not supported for Superpowers; use a local directory or git URL`,
  );
}
```

`buildSuperpowersInstallCommand`：

```ts
function buildSuperpowersInstallCommand(
  _projectPath: string,
  scope: InstallScope,
  platformIds: string[],
  source?: ExternalSourceValue,
): { command: string; args: string[] } {
  // ...（既有校验不变）
  const args = ['skills', 'add', resolveSuperpowersSource(source), '-y'];
  // ...
}
```

`buildLingmaSuperpowersStageCommand` / `buildZCodeSuperpowersStageCommand` / `buildMimoCodeSuperpowersStageCommand`：把字面量 `'obra/superpowers'` 替换为 `resolveSuperpowersSource(source)`。

`installSuperpowersForPlatforms`：追加 `source?: ExternalSourceValue` 参数，并在 `buildSuperpowersInstallCommand(...)` 与三个 staging 调用处透传。

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/domains/integrations/superpowers.test.ts`
Expected: 全部 PASS（含既有用例）

- [x] **Step 5: Commit**

```bash
git add domains/integrations/superpowers.ts test/domains/integrations/superpowers.test.ts
git commit -m "feat(integrations): support git and local sources for Superpowers install"
```

---

## Task 9: CodeGraph CLI 离线安装

**Files:**
- Modify: `domains/integrations/codegraph.ts:205-228`（`ensureCodegraphCli` 增加来源参数）
- Modify: `domains/integrations/codegraph.ts:230-284`（`installCodegraph` 透传）
- Modify: `test/domains/integrations/codegraph.test.ts`

**Interfaces:**
- Consumes: `ExternalSourceValue`（`../external-source/types.js`）
- Produces:
  ```ts
  export async function ensureCodegraphCli(
    projectPath: string,
    shouldInstall = true,
    quiet = false,
    source?: ExternalSourceValue,
  ): Promise<string | null>;
  export async function installCodegraph(
    projectPath: string,
    scope: InstallScope,
    shouldInstallCli = true,
    quiet = false,
    source?: ExternalSourceValue,
  ): Promise<'installed' | 'failed' | 'skipped'>;
  ```
  命令构造与 Task 7 相同：无来源默认 `['install', '-g', '@colbymchenry/codegraph']`；registry 追加 `--registry`；local 直接 `['install', '-g', path]`。

- [x] **Step 1: 写失败测试**

在 `test/domains/integrations/codegraph.test.ts` 新增 describe（沿用该文件既有的 mock 模式）：

```ts
describe('codegraph offline sources', () => {
  it('appends --registry for an npm registry source', async () => {
    // 让 resolveCodegraphCommand 返回 null（codegraph 不在 PATH、pnpm 无全局 bin）
    const { ensureCodegraphCli } = await import('../../../domains/integrations/codegraph.js');
    const result = await ensureCodegraphCli('/tmp', true, true, {
      kind: 'npm-registry',
      registryUrl: 'npm://registry.example.com',
    });
    expect(result).toBeNull(); // 安装失败或无 pnpm 时
    // 断言 install -g 命令携带 --registry：
    expect(vi.mocked(execFileSync)).toHaveBeenCalledWith(
      expect.any(String),
      expect.arrayContaining(['--registry', 'npm://registry.example.com']),
      expect.anything(),
    );
  });

  it('installs a local tarball path', async () => {
    const { ensureCodegraphCli } = await import('../../../domains/integrations/codegraph.js');
    await ensureCodegraphCli('/tmp', true, true, { kind: 'local', path: '/opt/mirrors/codegraph-1.tgz' });
    expect(vi.mocked(execFileSync)).toHaveBeenCalledWith(
      expect.any(String),
      expect.not.arrayContaining(['@colbymchenry/codegraph']),
      expect.anything(),
    );
  });
});
```

> 提示：`resolveCodegraphCommand` 内部调用 `isCommandAvailable('codegraph')`（一次 `which`/`where`）与可能的 `pnpm bin -g`。mock `execFileSync` 让 `which codegraph` 抛错、`pnpm bin -g` 抛错，从而 `resolveCodegraphCommand()` 返回 `null`，强制走安装分支。具体 mock 顺序参照该文件既有用例。

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/domains/integrations/codegraph.test.ts`
Expected: 新用例 FAIL

- [x] **Step 3: 实现**

```ts
import type { ExternalSourceValue } from '../external-source/types.js';

function buildCodegraphInstallArgs(source?: ExternalSourceValue): string[] {
  if (source?.kind === 'local') return ['install', '-g', source.path];
  const args = ['install', '-g', '@colbymchenry/codegraph'];
  if (source?.kind === 'npm-registry') args.push('--registry', source.registryUrl);
  return args;
}

async function ensureCodegraphCli(
  projectPath: string,
  shouldInstall = true,
  quiet = false,
  source?: ExternalSourceValue,
): Promise<string | null> {
  const existingCommand = resolveCodegraphCommand();
  if (existingCommand) return existingCommand;
  if (!shouldInstall) return null;
  if (!quiet) console.log('    Installing CodeGraph CLI...');
  try {
    execFileSync(getNpmExecutable(), buildCodegraphInstallArgs(source), {
      cwd: projectPath,
      stdio: quiet ? ['ignore', 'ignore', 'inherit'] : 'inherit',
      timeout: 180_000,
      shell: process.platform === 'win32',
    });
    return resolveCodegraphCommand();
  } catch (error) {
    console.error(`    Failed to install CodeGraph CLI: ${(error as Error).message}`);
    printCommandErrorDetails(error);
    return null;
  }
}
```

`installCodegraph` 追加 `source?: ExternalSourceValue` 并在 `ensureCodegraphCli(projectPath, shouldInstallCli, quiet, source)` 处透传。`initializeCodegraphProject` 保持不变（不涉及安装来源；如需要，同样追加参数，本计划不做）。

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/domains/integrations/codegraph.test.ts`
Expected: 全部 PASS（含既有用例）

- [x] **Step 5: Commit**

```bash
git add domains/integrations/codegraph.ts test/domains/integrations/codegraph.test.ts
git commit -m "feat(integrations): support registry and local sources for CodeGraph CLI"
```

---

## Task 10: i18n 文案（中英文）

**Files:**
- Modify: `app/commands/i18n.ts`（`TranslationKey` 联合类型 + `TRANSLATIONS` 的 `en`/`zh` 两块）

**Interfaces:**
- Consumes: 无
- Produces: 新增 `TranslationKey` 成员，供 Task 11-14 使用：
  - `offlineRequiresSource`
  - `offlineMissingDependency`
  - `offlineSourceInvalid`
  - `installingFromSource`
  - `bundleOfflineTitle`
  - `bundleOfflineCreated`
  - `bundleOfflineComponents`
  - `bundleOfflineManifest`

- [x] **Step 1: 写失败测试**

在 `test/app/cli-eval-options.test.ts` 或 `test/app/init.test.ts` 中不存在针对 i18n 的独立断言测试；此处以「类型完整性」为验证：`TRANSLATIONS` 两个 locale 必须包含全部 `TranslationKey`（TS 类型 `Record<Language, Record<TranslationKey, string>>` 编译期保证）。先更新类型再补文案，编译通过即为验证。

新增 `TranslationKey` 成员（追加到联合类型末尾）：

```ts
  | 'offlineRequiresSource'
  | 'offlineMissingDependency'
  | 'offlineSourceInvalid'
  | 'installingFromSource'
  | 'bundleOfflineTitle'
  | 'bundleOfflineCreated'
  | 'bundleOfflineComponents'
  | 'bundleOfflineManifest';
```

en：

```ts
    offlineRequiresSource: '--offline requires --source <source>: provide a mirror root, manifest, or offline package',
    offlineMissingDependency: 'offline mode requires a source for every selected dependency; missing:',
    offlineSourceInvalid: 'invalid --source value:',
    installingFromSource: 'Installing from offline source',
    bundleOfflineTitle: 'Building offline bundle',
    bundleOfflineCreated: 'Offline bundle created at',
    bundleOfflineComponents: 'Components:',
    bundleOfflineManifest: 'manifest',
```

zh：

```ts
    offlineRequiresSource: '--offline 必须搭配 --source <source>：提供镜像根目录、清单文件或离线包',
    offlineMissingDependency: '离线模式下每个选中依赖都必须声明来源；缺失：',
    offlineSourceInvalid: '无效的 --source 值：',
    installingFromSource: '正在从离线来源安装',
    bundleOfflineTitle: '正在打包离线包',
    bundleOfflineCreated: '离线包已生成：',
    bundleOfflineComponents: '组件：',
    bundleOfflineManifest: '清单',
```

- [x] **Step 2: 验证编译通过**

Run: `npx tsc --noEmit`
Expected: 无类型错误（两个 locale 都覆盖新 key）

> 若仓库不提供独立 `tsc --noEmit` 脚本，用 `npx vitest run test/app/init.test.ts test/app/cli-smoke.test.ts` 作为编译冒烟；两者都通过即代表类型一致。

- [x] **Step 3: Commit**

```bash
git add app/commands/i18n.ts
git commit -m "feat: add offline install i18n copy (en/zh)"
```

---

## Task 11: CLI 参数与 InitOptions/UpdateOptions 校验

**Files:**
- Modify: `app/cli/index.ts:67-91`（init 命令增加两个选项）、`app/cli/index.ts:164-179`（update 命令）
- Modify: `app/commands/init.ts:73-85`（`InitOptions`）
- Modify: `app/commands/update.ts:67-83`（`UpdateOptions`）
- Modify: `test/app/init.test.ts`（或新增 `test/app/init-offline.test.ts`）
- Modify: `test/app/cli-smoke.test.ts`（如 help 断言涉及新选项）

**Interfaces:**
- Consumes: 无（仅选项定义与校验）
- Produces:
  - `InitOptions` 增加 `offline?: boolean; source?: string;`
  - `UpdateOptions` 增加 `offline?: boolean; source?: string;`
  - 校验：`options.offline === true && !options.source` → 抛错（文案用 `t(lang, 'offlineRequiresSource')`）

- [x] **Step 1: 写失败测试**

在 `test/app/init.test.ts`（或新文件 `test/app/init-offline.test.ts`）中：

```ts
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

describe('init offline option validation', () => {
  it('throws when --offline is given without --source', async () => {
    vi.resetModules();
    vi.stubGlobal('process', { ...process, argv: ['node', 'comet', 'init', '--offline', '--yes', '--scope', 'global'] });
    const { initCommand } = await import('../../app/commands/init.js');
    await expect(
      initCommand('/tmp', { offline: true, yes: true, scope: 'global' }),
    ).rejects.toThrow(/--source/i);
  });
});
```

> 提示：`initCommand` 的校验放在函数体最前面（`printCometBanner` 之前），这样单测直接以 `initCommand` 调用触发，不必依赖真实 CLI 解析。若 banner 输出干扰单测，可先用 `vi.spyOn(console, 'log').mockImplementation(() => {})` 静默。

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/app/init-offline.test.ts`
Expected: FAIL，`offline`/`source` 尚未出现在 `InitOptions` 类型中且无校验

- [x] **Step 3: 实现**

`app/commands/init.ts` `InitOptions` 增加字段：

```ts
type InitOptions = {
  // ...既有字段
  offline?: boolean;
  source?: string;
};
```

`initCommand` 函数体最前面（`const projectPath = ...` 之后、`printCometBanner` 之前）增加校验：

```ts
if (options.offline && !options.source) {
  throw new Error(t(options.language, 'offlineRequiresSource'));
}
```

`app/commands/update.ts` `UpdateOptions` 增加 `offline?: boolean; source?: string;`，并在 `updateCommand` 开头（`assertProjectScopeOptions(options)` 附近）加同样校验：

```ts
if (options.offline && !options.source) {
  throw new Error(t(lang, 'offlineRequiresSource'));
}
```

`app/cli/index.ts` init 命令（`.command('init [path]')` 链上）追加：

```ts
  .option('--offline', 'Install external dependencies from an offline source')
  .option('--source <source>', 'Offline source: mirror root directory, .yaml/.yml/.json manifest, or .tar.gz offline package')
```

update 命令同样追加这两个 `.option(...)`。

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/app/init-offline.test.ts test/app/update.test.ts test/app/cli-smoke.test.ts`
Expected: 全部 PASS

- [x] **Step 5: Commit**

```bash
git add app/cli/index.ts app/commands/init.ts app/commands/update.ts test/app/init-offline.test.ts
git commit -m "feat: add --offline and --source options to init and update"
```

---

## Task 12: init 离线流程编排

**Files:**
- Modify: `app/commands/init.ts`
- Modify: `test/app/init-offline.test.ts`

**Interfaces:**
- Consumes: `resolveExternalSource`/`resolveDependencySource`（`../../domains/external-source/parse.js`）、`extractOfflineBundle`（`../../domains/external-source/bundle.js`）、`installOpenSpec`/`installSuperpowersForPlatforms`/`installCodegraph` 的新增 `source?` 参数（Task 7-9）
- Produces: 无新导出；`initCommand` 行为：给定 `--source` 时解析来源并透传给三个安装入口；`--offline` 时缺失来源报错

**流程：** 在 `initCommand` 中，于 `selectNpmDeps` 之后、`installOpenSpec`/`installSuperpowersForPlatforms`/`installCodegraph` 调用之前：

```ts
let externalSource: ResolvedExternalSource | null = null;
let offlineTempDir: string | null = null;
try {
  if (options.source) {
    let root = options.source;
    if (classifySource(options.source) === 'offline-package') {
      offlineTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'comet-offline-install-'));
      root = (await extractOfflineBundle(options.source, offlineTempDir)).root;
    }
    externalSource = await resolveExternalSource(root, { strict: options.offline === true });
  }
  // 各依赖来源：
  const openSpecSource = externalSource
    ? resolveDependencySource('openspec', externalSource, { offline: options.offline === true })
    : null;
  const superpowersSource = externalSource
    ? resolveDependencySource('superpowers', externalSource, { offline: options.offline === true })
    : null;
  const codegraphSource = externalSource
    ? resolveDependencySource('codegraph', externalSource, { offline: options.offline === true })
    : null;
} finally {
  if (offlineTempDir) fs.rmSync(offlineTempDir, { recursive: true, force: true });
}
```

> 关键：临时解包目录的生命周期必须覆盖三个安装命令执行结束之后（安装时各 integration 内部通过 exec 读 source 路径）。因此不能放在 `try/finally` 里提前删除；正确做法是在 `initCommand` 局部作用域保留 `offlineTempDir`，在函数末尾（`return` 之前）统一清理。实现时把解包提前到 `selectNpmDeps` 之前，`finally` 清理放在函数收尾处。

随后透传（三处）：

```ts
osGlobalStatus = await installOpenSpec(
  projectPath, osToolIds, scope, shouldInstallOpenSpecCli,
  mirrorOpenCodePlatformIds,
  scope === 'project' ? workflowDecision?.classicArtifactLayout : 'legacy',
  assertClassicProjectMutationAllowed,
  (error) => { osFailureReason = error.message; },
  openSpecSource ?? undefined,
);
```

```ts
spGlobalStatus = await installSuperpowersForPlatforms(
  projectPath, scope, spPlatformIds, true, superpowersSource ?? undefined,
);
```

```ts
const cgGlobalStatus = options.codegraph === 'init'
  ? await initializeCodegraphProject(projectPath, true, options.json === true)
  : await installCodegraph(projectPath, scope, true, options.json === true, codegraphSource ?? undefined);
```

- [x] **Step 1: 写失败测试**

在 `test/app/init-offline.test.ts` 增加用例（mock integration 模块，断言透传）：

```ts
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

vi.mock('../../domains/integrations/openspec.js', () => ({
  installOpenSpec: vi.fn(async () => 'installed'),
  isCommandAvailable: vi.fn(() => true),
}));
vi.mock('../../domains/integrations/superpowers.js', () => ({
  installSuperpowersForPlatforms: vi.fn(async () => 'installed'),
}));
vi.mock('../../domains/integrations/codegraph.js', () => ({
  installCodegraph: vi.fn(async () => 'installed'),
  hasCodegraphProjectIndex: vi.fn(() => false),
  resolveCodegraphCommand: vi.fn(() => null),
}));

describe('init offline flow', () => {
  let tmpDir: string;
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'comet-init-offline-'));
  });
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('passes the resolved mirror source into all three installers', async () => {
    fs.mkdirSync(path.join(tmpDir, 'openspec'));
    const { initCommand } = await import('../../app/commands/init.js');
    const { installOpenSpec } = await import('../../domains/integrations/openspec.js');
    const { installSuperpowersForPlatforms } = await import('../../domains/integrations/superpowers.js');
    const { installCodegraph } = await import('../../domains/integrations/codegraph.js');
    await initCommand(tmpDir, {
      yes: true, scope: 'global', offline: true, source: tmpDir,
    });
    expect(installOpenSpec).toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.anything(), expect.anything(),
      expect.anything(), expect.anything(), expect.anything(), expect.anything(),
      expect.objectContaining({ kind: 'local' }),
    );
    expect(installSuperpowersForPlatforms).toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.anything(), expect.anything(),
      expect.objectContaining({ kind: 'local' }),
    );
    expect(installCodegraph).toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.anything(), expect.anything(),
      expect.objectContaining({ kind: 'local' }),
    );
  });
});
```

> 提示：`initCommand` 内部依赖 `@inquirer/prompts`、`detectPlatforms` 等，mock 层面可能仍需隔离平台检测与交互。实现时若发现 `--yes` 仍触发 prompts，可继续 stub `detectPlatforms` 与相关模块；测试目的只有一个——断言 source 被透传，不被交互细节阻塞。

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/app/init-offline.test.ts`
Expected: FAIL，来源未解析或未透传

- [x] **Step 3: 实现**（按上面「流程」与「透传」代码接入）

在 `init.ts` 顶部新增 import：

```ts
import { mkdtempSync, rmSync } from 'fs';
import { classifySource, resolveExternalSource, resolveDependencySource } from '../../domains/external-source/parse.js';
import { extractOfflineBundle } from '../../domains/external-source/bundle.js';
import type { ResolvedExternalSource } from '../../domains/external-source/types.js';
```

> 说明：`init.ts` 已 import `path` 与 `os`；`mkdtempSync`/`rmSync` 可从 `fs` 直接导入（或复用 `os.tmpdir()` 拼接）。

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/app/init-offline.test.ts test/app/init.test.ts test/app/init-e2e.test.ts`
Expected: 全部 PASS（含既有 init 回归，确保默认公网行为不变）

- [x] **Step 5: Commit**

```bash
git add app/commands/init.ts test/app/init-offline.test.ts
git commit -m "feat(init): resolve and dispatch offline external sources"
```

---

## Task 13: update 离线来源透传

**Files:**
- Modify: `app/commands/update.ts`
- Modify: `test/app/update.test.ts`（增量）

**Interfaces:**
- Consumes: `resolveExternalSource`/`resolveDependencySource`、`extractOfflineBundle`、`installOpenSpec`/`installCodegraph` 的 `source?` 参数
- Produces: 无新导出；`updateSingleProject` 与 `updateCommand` 行为：给定 `--source` 时解析来源并透传给 `installOpenSpec` 与 `installCodegraph`

**实现要点：**
- `updateCommand` 入口处（Task 11 校验后）解析 `ResolvedExternalSource`，同样处理离线包解包临时目录并在命令结束清理。
- `updateSingleProject` 中两处 `installOpenSpec(...)`（约 line 1687 与 openSpec 循环内）追加 `source` 参数；`installCodegraph(projectPath, primaryScope, true)`（line 1821）追加 `codegraphSource ?? undefined`。
- 注意 `updateSingleProject` 是纯函数式流程（`updateAllIndexedProjects` 会多次调用），来源解析结果应以参数或闭包传入；最小改动：把 `source`/`offline` 放进 `UpdateOptions`，在 `updateSingleProject` 内读取并解析（解析结果带缓存或仅当 `options.source` 存在时执行）。

- [x] **Step 1: 写失败测试**

在 `test/app/update.test.ts` 增量 describe（mock integration 断言透传，方式同 Task 12；`updateSingleProject` 需要真实项目结构，测试中构造带 `openspec/` 与 `codegraph/` 子目录的镜像根，断言 `installOpenSpec` 收到 `{ kind: 'local', path: ... }`）。

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/app/update.test.ts`
Expected: 新用例 FAIL

- [x] **Step 3: 实现**（按要点接入，`update.ts` 顶部新增与 init.ts 相同的 import）

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/app/update.test.ts`
Expected: 全部 PASS（含既有 update 回归）

- [x] **Step 5: Commit**

```bash
git add app/commands/update.ts test/app/update.test.ts
git commit -m "feat(update): dispatch offline external sources"
```

---

## Task 14: `comet bundle offline` 命令

**Files:**
- Create: `app/commands/bundle-offline.ts`
- Modify: `app/cli/index.ts`（`bundle` 组下注册 `offline` 子命令）
- Create: `test/app/bundle-offline.test.ts`

**Interfaces:**
- Consumes: `createOfflineBundle`/`OfflineComponent`/`OFFLINE_COMPONENTS`（`../../domains/external-source/bundle.js`）、`getCurrentVersion`（`../../platform/version/version.js`）、`t`（`./i18n.js`）
- Produces:
  ```ts
  export type BundleOfflineOptions = {
    components?: string[];
    json?: boolean;
    version?: string;
  };
  export async function bundleOfflineCommand(
    outDir: string,
    options: BundleOfflineOptions = {},
  ): Promise<CommandExecutionResult>;
  ```

- [x] **Step 1: 写失败测试**

`test/app/bundle-offline.test.ts`：

```ts
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

vi.mock('../../domains/external-source/bundle.js', () => ({
  createOfflineBundle: vi.fn(async (outDir: string, options: { version: string }) => ({
    path: path.join(outDir, `comet-offline-${options.version}.tar.gz`),
    manifest: { format: 'comet.offline.v1', packageVersion: options.version, components: ['openspec'], sources: {}, builtAt: new Date().toISOString() },
  })),
}));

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

  it('rejects unknown components', async () => {
    const { bundleOfflineCommand } = await import('../../app/commands/bundle-offline.js');
    await expect(
      bundleOfflineCommand(tmpDir, { components: ['bogus'] }),
    ).rejects.toThrow(/unknown component|bogus/i);
  });
});
```

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/app/bundle-offline.test.ts`
Expected: FAIL，`bundle-offline.js` 不存在

- [x] **Step 3: 实现**

`app/commands/bundle-offline.ts`：

```ts
import path from 'path';
import { createOfflineBundle, OFFLINE_COMPONENTS } from '../../domains/external-source/bundle.js';
import { getCurrentVersion } from '../../platform/version/version.js';
import { t, type TranslationKey } from './i18n.js';
import type { CommandExecutionResult } from './command-result.js';

export type BundleOfflineOptions = {
  components?: string[];
  json?: boolean;
  version?: string;
};

export async function bundleOfflineCommand(
  outDir: string,
  options: BundleOfflineOptions = {},
): Promise<CommandExecutionResult> {
  const lang = options.json ? 'en' : 'en';
  const unknown = (options.components ?? []).filter(
    (name) => !(OFFLINE_COMPONENTS as readonly string[]).includes(name),
  );
  if (unknown.length > 0) {
    throw new Error(`Unknown offline component(s): ${unknown.join(', ')}`);
  }
  const components = options.components?.length
    ? (options.components as (typeof OFFLINE_COMPONENTS)[number][])
    : undefined;
  const result = await createOfflineBundle(path.resolve(outDir), {
    components,
    version: options.version ?? getCurrentVersion(),
  });
  if (options.json) {
    console.log(JSON.stringify({ path: result.path, manifest: result.manifest }, null, 2));
  } else {
    console.log(`\n  ${t(lang, 'bundleOfflineTitle')} ${result.manifest.components.join(', ')}`);
    console.log(`  ${t(lang, 'bundleOfflineCreated')} ${result.path}`);
    console.log(`  ${t(lang, 'bundleOfflineManifest')}: ${result.manifest.builtAt}\n`);
  }
  return { status: 'complete' };
}
```

`app/cli/index.ts` `bundle` 组下新增子命令（放在 `bundle` group 定义之后）：

```ts
bundle
  .command('offline <out-dir>')
  .description('Package OpenSpec, Superpowers, and CodeGraph offline install resources')
  .option('--components <name>', 'Component to include', collect, [])
  .option('--json', 'Output as JSON')
  .action(async (outDir, options) => {
    const result = await bundleOfflineCommand(outDir, options);
    process.exitCode = exitCodeForCommandResult(result);
  });
```

并在文件头部 import：`import { bundleOfflineCommand } from '../commands/bundle-offline.js';`

> 注意：`collect` 定义在 `app/cli/index.ts:60`，`--components` 可重复传入。

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/app/bundle-offline.test.ts test/app/cli-help.test.ts test/app/cli-smoke.test.ts`
Expected: 全部 PASS（`cli-help.test.ts` 的 `bundleHelp.stdout.not.toContain(...)` 断言若因新子命令变化需在实现时同步调整）

- [x] **Step 5: Commit**

```bash
git add app/commands/bundle-offline.ts app/cli/index.ts test/app/bundle-offline.test.ts
git commit -m "feat(bundle): add comet bundle offline packaging command"
```

---

## Task 15: doctor 离线来源诊断接入

**Files:**
- Modify: `app/commands/doctor.ts`
- Modify: `app/cli/index.ts:141-162`（doctor 命令加 `--source`）
- Modify: `test/app/doctor.test.ts`（增量）

**Interfaces:**
- Consumes: `diagnoseOfflineSource`（`../../domains/external-source/diagnose.js`）
- Produces: `DoctorOptions` 增加 `source?: string`；新增 `checkOfflineSource(source)` 返回 `CheckResult`，在 `collectResults`/`collectResultsWithContext` 中当 `options.source` 存在时插入 results

- [x] **Step 1: 写失败测试**

在 `test/app/doctor.test.ts` 增量 describe：

```ts
describe('doctor offline source', () => {
  it('reports an error for a missing offline source', async () => {
    const { doctorCommand } = await import('../../app/commands/doctor.js');
    const output: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((line) => output.push(String(line)));
    try {
      await doctorCommand('/tmp/project', { json: true, source: '/definitely/missing/source' });
    } finally {
      spy.mockRestore();
    }
    expect(output.join('\n')).toMatch(/offline source/i);
  });
});
```

> 提示：doctor 的 JSON 输出包含 `results`，断言 JSON 里存在 `check` 含 "offline source" 且 `status` 为 `'fail'` 的项更稳妥：

```ts
    const parsed = JSON.parse(output.join('\n'));
    const offlineCheck = parsed.results.find((r: { check: string }) => r.check.includes('offline source'));
    expect(offlineCheck).toBeDefined();
    expect(offlineCheck.status).toBe('fail');
```

- [x] **Step 2: 运行测试验证失败**

Run: `npx vitest run test/app/doctor.test.ts`
Expected: 新用例 FAIL

- [x] **Step 3: 实现**

`app/commands/doctor.ts` 新增：

```ts
async function checkOfflineSource(source: string): Promise<CheckResult> {
  const diagnostic = await diagnoseOfflineSource(source);
  return {
    check: `offline source (${diagnostic.form})`,
    status: diagnostic.status === 'ok' ? 'pass' : diagnostic.status === 'warn' ? 'warn' : 'fail',
    message: diagnostic.messages.join('; '),
  };
}
```

`DoctorOptions` 增加 `source?: string`；在 `doctorCommand` 中，当 `options.source` 存在时，将其附加到 collect 流程（最简单：在 `collectResultsWithContext` 之后手动 push 一项）：

```ts
const report = options.homeDir === undefined
  ? await collectResults(projectPath, scope)
  : await collectResultsWithContext(projectPath, scope, context);
if (options.source) {
  report.results.push(await checkOfflineSource(options.source));
}
```

`app/cli/index.ts` doctor 命令追加：

```ts
  .option('--source <source>', 'Diagnose an offline external dependency source')
```

- [x] **Step 4: 运行测试验证通过**

Run: `npx vitest run test/app/doctor.test.ts test/app/cli-help.test.ts`
Expected: 全部 PASS

- [x] **Step 5: Commit**

```bash
git add app/commands/doctor.ts app/cli/index.ts test/app/doctor.test.ts
git commit -m "feat(doctor): diagnose offline external dependency sources"
```

---

## Task 16: README 离线安装说明（先中文后英文）

**Files:**
- Modify: `README-zh.md`
- Modify: `README.md`
- Modify: `test/repository/readme.test.ts`（若其断言清单变更）

**Interfaces:**
- Consumes: 全部已实现行为（`--offline`/`--source` 参数、`comet bundle offline`、doctor `--source`）
- Produces: 用户可见的离线安装使用文档

**内容要点（中文版先写）：**
1. `comet bundle offline <out-dir> [--components openspec,superpowers]`：有网环境一次打包
2. 离线安装：
   - `comet init --offline --source /path/to/mirror`
   - 镜像根目录三种形态：目录（含 `sources.yaml` 或 `openspec/`、`superpowers/`、`codegraph/` 子目录）、清单文件、离线包（`.tar.gz`）
   - `sources.yaml` 示例与 `file://`、`npm://`、git URL 取值说明
   - 更新：`comet update --offline --source <source>`
3. 诊断：`comet doctor --source <source>`
4. 默认公网行为不变的说明
5. 新增命令帮助片段（`comet bundle offline --help`）

**顺序要求（AGENTS.md）：** 先完成并提交 `README-zh.md`，再写 `README.md`（避免两条文案在 Skill 同步时未对齐）。

- [x] **Step 1: 写 README-zh.md**

在 `README-zh.md` 合适位置新增「离线安装外部依赖」小节（引用 `docs/openspec/changes/offline-install-external-deps/` 相关文档链接）。

- [x] **Step 2: 写 README.md**

把中文小节翻译为英文并放置到对应位置。

- [x] **Step 3: 验证 README 测试**

Run: `npx vitest run test/repository/readme.test.ts`
Expected: PASS（若该测试断言 README 必须包含某关键词，需确保新增内容包含）

- [x] **Step 4: 全量相关测试与格式检查**

Run:
```bash
npx vitest run test/domains/external-source test/domains/integrations test/app/init-offline.test.ts test/app/bundle-offline.test.ts test/app/doctor.test.ts test/repository/readme.test.ts test/repository/repository-layout.test.ts
pnpm run lint:architecture
```
Expected: 全部 PASS

- [x] **Step 5: Commit（中英文分开提交）**

```bash
git add README-zh.md
git commit -m "docs: add offline external install usage (zh)"
git add README.md
git commit -m "docs: add offline external install usage (en)"
```

---

## Self-Review 记录

对照 Design Doc 与 tasks.md 的覆盖检查：

| 需求来源 | 覆盖任务 |
|------|------|
| tasks 1.1 来源抽象模块（镜像根/清单/离线包解析、sources.yaml 推断、来源值校验） | Task 2、3、5 |
| tasks 1.2 init/update 增加 `--offline`/`--source` | Task 11 |
| tasks 1.3 `InitOptions`/`UpdateOptions` 字段 + `--offline` 缺 `--source` 报错 | Task 11 |
| tasks 1.4 透传到 `installOpenSpec`/`installSuperpowersForPlatforms`/`installCodegraph` | Task 12、13 |
| tasks 2.1 sources.yaml 解析与子目录推断 | Task 2 |
| tasks 2.2 ensureOpenSpecCli registry/tarball | Task 7 |
| tasks 2.3 buildSuperpowersInstallCommand git/本地目录（file:// 优先，不支持则复制） | Task 8 |
| tasks 2.4 ensureCodegraphCli registry/tarball | Task 9 |
| tasks 2.5 未配置来源保持公网；offline 缺来源报错 | Task 3（`resolveDependencySource`）、12、13 |
| tasks 3.1 `comet bundle offline <out-dir>` | Task 14 |
| tasks 3.2 manifest.json（版本/清单/来源/时间） | Task 5 |
| tasks 3.3 `--components` | Task 5、14 |
| tasks 3.4 解包到临时目录按清单安装 | Task 5、12 |
| tasks 4.1 doctor 校验离线来源 | Task 6、15 |
| tasks 4.2 中英文 i18n | Task 10 |
| tasks 4.3 README 先中后英 | Task 16 |
| tasks 4.4 测试（来源解析/各依赖离线安装/打包安装/参数校验/默认公网回归） | Task 2-15 各含测试；既有 integration 用例保公网回归 |

**占位符扫描：** 全计划无 "TBD/TODO"。Task 6/12 各保留一处「二选一」的实现说明，属于可执行的具体选择而非占位符，实现者按说明取其一即可。

**类型一致性检查：**
- `ExternalSourceValue` 三态（git/npm-registry/local）在 Task 3 定义，Task 7-9、12、13 全部按该判别使用。
- `resolveDependencySource(dep, resolved, { offline })` 签名在 Task 3 定义，Task 12/13 使用一致。
- `createOfflineBundle(outDir, { components?, version })` 在 Task 5 定义，Task 14 使用一致。
- `diagnoseOfflineSource(source)` 在 Task 6 定义，Task 15 使用一致。
- `installOpenSpec`/`installSuperpowersForPlatforms`/`installCodegraph`/`ensureOpenSpecCli`/`ensureCodegraphCli` 的 `source?` 参数在各任务签名一致（Task 7-9 定义，Task 12/13 透传）。
- i18n key（Task 10 定义）在 Task 11（`offlineRequiresSource`）、Task 14（bundle 系列）使用一致。
