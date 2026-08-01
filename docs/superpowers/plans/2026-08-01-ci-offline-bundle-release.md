---
change: ci-offline-bundle-release
design-doc: docs/superpowers/specs/2026-08-01-ci-offline-bundle-release-design.md
base-ref: 905617874d22e645e575f88a6b0ba59e29d0f38f
archived-with: 2026-08-01-ci-offline-bundle-release
---

# CI 离线打包与 Release 发布 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `comet bundle offline` 支持打包 Comet 本体组件（comet），并新增 GitHub Actions 工作流自动打包「Comet 本体 + OpenSpec + Superpowers + CodeGraph」离线包、按触发方式可选发布到 GitHub Release。

**Architecture:** `domains/external-source/bundle.ts` 负责打包逻辑：`OFFLINE_COMPONENTS` 追加 `'comet'`，comet 分支复用 `stageNpmTarball(<本地项目根>, staging, true)` 执行 `npm pack <本地根> --ignore-scripts`（跳过 prepare 钩子、打包当前 checkout 的 dist），`sources.comet` 记为 `'@rpamis/comet'`。CI 只做编排：独立 `offline-bundle.yml` 工作流 checkout → install → build → `comet bundle offline` → upload artifact → 按 tag 触发或 `publish` 开关经 `softprops/action-gh-release` 发布。

**Tech Stack:** TypeScript ESM、Commander CLI、`child_process.execFileSync`、GitHub Actions（actionlint 校验、commit SHA pin）、vitest。

## Global Constraints

- `OFFLINE_COMPONENTS` 顺序固定为 `['comet', 'openspec', 'superpowers', 'codegraph']`；`OfflineComponent` 联合类型随之扩展。
- comet 打包必须走 `npm pack <本地项目根> --ignore-scripts`：`--ignore-scripts` 跳过 `prepare` 钩子（prepare 会跑 husky + build.js，避免打包时重复构建）；本地需先 `pnpm build`（CI 强制 `pnpm build` 步骤，README 说明）。
- `sources.comet` 值采用包规范字符串 `'@rpamis/comet'`（与 openspec/codegraph 的 npm 包来源形态一致，机器无关；任务 1.1 约定）。
- 离线包文件名仍为 `comet-offline-<version>.tar.gz`（`version = getCurrentVersion()`）；comet 组件 tarball 为 `rpamis-comet-<version>.tgz`（本地 pack 产物命名）。
- **离线安装兼容性**：`init.ts` / `update.ts` / `parse.ts` 只按 `DEP_IDS = ['openspec','superpowers','codegraph']` 消费离线包，manifest 多出 `comet` 组件不影响安装路径，无需改动这些文件。
- 新增 workflow `.github/workflows/offline-bundle.yml` 必须通过 `test/repository/ci-workflows.test.ts` 的「第三方 action 必须 pin 到 40 位 commit SHA」检查（`uses: owner/action@<40hex> # vX.Y.Z`，`docker://` 与 `./` 除外）。ci.yml 的 `workflow-lint` job 会对全部 workflow 跑 actionlint。
- 文档顺序：先中文 README-zh.md，再英文 README.md；CLI 帮助文本随描述变更同步更新两处 README 的 usage 代码块。
- 代码变更后须写英文 CHANGELOG；版本号只比 master（0.4.0-beta.11）大一个版本 → 0.4.0-beta.12，同步 package.json / package-lock.json / assets/manifest.json / `test/repository/release-metadata.test.ts`。

## File Structure

- Modify `domains/external-source/bundle.ts` — `OFFLINE_COMPONENTS` 加 comet、`getProjectRoot()`、`stageNpmTarball` 加 `ignoreScripts`、`createOfflineBundle` 加 comet 分支与未知组件校验
- Modify `app/commands/bundle-offline.ts` — 未知组件报错消息列出合法名
- Modify `app/cli/index.ts:636` — bundle offline 描述包含 Comet
- Modify `test/domains/external-source/bundle.test.ts` — comet 组件、缺省四组件、bogus 报错用例
- Modify `test/app/bundle-offline.test.ts` — 报错消息断言含合法名
- Create `.github/workflows/offline-bundle.yml` — CI 打包 + 发布
- Modify `README-zh.md` / `README.md` — CI 打包发布章节 + usage 帮助块
- Modify `CHANGELOG.md`、`package.json`、`package-lock.json`、`assets/manifest.json`、`test/repository/release-metadata.test.ts` — 版本 0.4.0-beta.12

---

### Task 1: comet 组件纳入离线包（domain + 命令层 + 测试）

**Files:**
- Modify: `domains/external-source/bundle.ts`
- Modify: `app/commands/bundle-offline.ts`
- Modify: `app/cli/index.ts:636`
- Test: `test/domains/external-source/bundle.test.ts`
- Test: `test/app/bundle-offline.test.ts`

**Interfaces:**
- Consumes: 现有 `stageNpmTarball(packageSpec, stagingDir)`（签名扩展为三参）、`createOfflineBundle(outDir, options)`、`OFFLINE_COMPONENTS`、`ExternalSourceError`。
- Produces:
  - `OFFLINE_COMPONENTS: readonly ['comet','openspec','superpowers','codegraph']`
  - `stageNpmTarball(packageSpec: string, stagingDir: string, ignoreScripts = false): Promise<void>` — 为 true 时 npm pack 追加 `--ignore-scripts`
  - `getProjectRoot(): string`（bundle.ts 内部私有函数）— 从当前模块向上定位 `name === '@rpamis/comet'` 的 package.json 根
  - `createOfflineBundle` 新增：`component === 'comet'` 分支（打包本地根 → `staging/comet`，`sources.comet = '@rpamis/comet'`）；未知组件抛 `ExternalSourceError`，消息含合法名列表
  - `bundleOfflineCommand` 未知组件报错：`Unknown offline component(s): X. Valid components: comet, openspec, superpowers, codegraph`
  - CLI 描述：`Package Comet, OpenSpec, Superpowers, and CodeGraph offline install resources`

- [x] **Step 1: 写失败测试（bundle.test.ts 三个新用例）**

在 `test/domains/external-source/bundle.test.ts` 的 describe 内、`it('rejects an offline package with a missing component directory', ...)` 用例之后追加三个用例。mock 统一约定：`npm pack` 时若 `args[1]`（packageSpec）为本地根路径（不以 `@` 开头且不含 `://`），写出 `rpamis-comet-<version>.tgz`；否则按 spec 是否含 `openspec` 区分。

```ts
it('includes the comet component when --components comet is requested', async () => {
  const { createOfflineBundle, extractOfflineBundle } =
    await import('../../../domains/external-source/bundle.js');
  mockedExecFileSync.mockImplementation((command, args) => {
    if (command === 'npm' && Array.isArray(args) && args[0] === 'pack') {
      const spec = args[1] as string;
      const dest = args[args.indexOf('--pack-destination') + 1] as string;
      fs.mkdirSync(dest, { recursive: true });
      const isLocalRoot = !spec.startsWith('@') && !spec.includes('://');
      const fileName = isLocalRoot
        ? 'rpamis-comet-0.4.0-beta.11.tgz'
        : spec.includes('openspec')
          ? 'openspec-1.5.0.tgz'
          : 'codegraph-2.0.0.tgz';
      fs.writeFileSync(path.join(dest, fileName), 'opaque');
      return Buffer.from(fileName);
    }
    return Buffer.from('');
  });
  const result = await createOfflineBundle(path.join(tmpDir, 'out-comet'), {
    components: ['comet'],
    version: '0.4.0-beta.11',
  });
  expect(result.manifest.components).toEqual(['comet']);
  expect(result.manifest.sources.comet).toBe('@rpamis/comet');
  const extracted = await extractOfflineBundle(result.path, path.join(tmpDir, 'extracted-comet'));
  expect(
    fs.readFileSync(path.join(extracted.root, 'comet', 'rpamis-comet-0.4.0-beta.11.tgz'), 'utf8'),
  ).toBe('opaque');
});

it('includes all four components by default when --components is omitted', async () => {
  const { createOfflineBundle } = await import('../../../domains/external-source/bundle.js');
  mockedExecFileSync.mockImplementation((command, args) => {
    if (command === 'npm' && Array.isArray(args) && args[0] === 'pack') {
      const spec = args[1] as string;
      const dest = args[args.indexOf('--pack-destination') + 1] as string;
      fs.mkdirSync(dest, { recursive: true });
      const isLocalRoot = !spec.startsWith('@') && !spec.includes('://');
      const fileName = isLocalRoot
        ? 'rpamis-comet-0.4.0-beta.11.tgz'
        : spec.includes('openspec')
          ? 'openspec-1.5.0.tgz'
          : 'codegraph-2.0.0.tgz';
      fs.writeFileSync(path.join(dest, fileName), 'opaque');
      return Buffer.from(fileName);
    }
    if (command === 'git' && args[0] === 'clone') {
      const clonePath = args[args.length - 1] as string;
      fs.mkdirSync(path.join(clonePath, '.claude', 'skills', 'test-driven-development'), {
        recursive: true,
      });
      fs.writeFileSync(
        path.join(clonePath, '.claude', 'skills', 'test-driven-development', 'SKILL.md'),
        '# TDD\n',
      );
      return Buffer.from('fake-clone');
    }
    return Buffer.from('');
  });
  const result = await createOfflineBundle(path.join(tmpDir, 'out-default'), {
    version: '0.4.0-beta.11',
  });
  expect(result.manifest.components).toEqual(['comet', 'openspec', 'superpowers', 'codegraph']);
});

it('rejects an unknown component and lists valid names including comet', async () => {
  const { createOfflineBundle } = await import('../../../domains/external-source/bundle.js');
  await expect(
    createOfflineBundle(path.join(tmpDir, 'out-bogus'), {
      components: ['bogus' as never],
      version: '0.4.0-beta.11',
    }),
  ).rejects.toThrow(
    /Unknown offline component\(s\): bogus\. Valid components: comet, openspec, superpowers, codegraph/u,
  );
});
```

- [x] **Step 2: 写失败测试（bundle-offline.test.ts 断言更新）**

把 `test/app/bundle-offline.test.ts` 中 `it('rejects unknown components', ...)` 用例整体替换为：

```ts
it('rejects unknown components and lists valid names including comet', async () => {
  const { bundleOfflineCommand } = await import('../../app/commands/bundle-offline.js');
  await expect(bundleOfflineCommand(tmpDir, { components: ['bogus'] })).rejects.toThrow(
    /Unknown offline component\(s\): bogus\. Valid components: comet, openspec, superpowers, codegraph/u,
  );
});
```

- [x] **Step 3: 运行测试确认失败**

Run: `npx vitest run test/domains/external-source/bundle.test.ts test/app/bundle-offline.test.ts`
Expected: comet 三个用例失败（如 `sources.comet` 为 undefined、`components` 缺 comet、bogus 未被拒绝）；app 用例因消息不含合法名而失败。既有 openspec/superpowers 用例应继续通过。

- [x] **Step 4: 实现 bundle.ts 变更**

在 `domains/external-source/bundle.ts` 依次修改：

(a) 新增 import（`bundle.ts` 顶部）：

```ts
import { fileURLToPath } from 'url';
```

(b) `OFFLINE_COMPONENTS` 追加 comet：

```ts
export const OFFLINE_COMPONENTS = ['comet', 'openspec', 'superpowers', 'codegraph'] as const;
```

(c) 在常量区新增 `PACKAGE_NAME` 与 `getProjectRoot()`（放在 `OPEN_SPEC_PACKAGE` 常量附近）：

```ts
const PACKAGE_NAME = '@rpamis/comet';

function getProjectRoot(): string {
  let current = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = path.join(current, 'package.json');
    if (fs.existsSync(candidate)) {
      const pkg = JSON.parse(fs.readFileSync(candidate, 'utf8')) as { name?: string };
      if (pkg.name === PACKAGE_NAME) return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new ExternalSourceError(
    'Unable to locate the Comet package root (no "@rpamis/comet" package.json found)',
  );
}
```

(d) `stageNpmTarball` 增加 `ignoreScripts` 参数：

```ts
async function stageNpmTarball(
  packageSpec: string,
  stagingDir: string,
  ignoreScripts = false,
): Promise<void> {
  fs.mkdirSync(stagingDir, { recursive: true });
  const args = ['pack', packageSpec];
  if (ignoreScripts) args.push('--ignore-scripts');
  args.push('--pack-destination', stagingDir);
  execFileSync(getNpmExecutable(), args, {
    cwd: os.tmpdir(),
    stdio: 'inherit',
    timeout: 300_000,
    shell: process.platform === 'win32',
  });
}
```

(e) `createOfflineBundle` 的组件循环：先校验未知组件，再新增 comet 分支：

```ts
    for (const component of components) {
      if (!(OFFLINE_COMPONENTS as readonly string[]).includes(component)) {
        throw new ExternalSourceError(
          `Unknown offline component(s): ${component}. Valid components: ${OFFLINE_COMPONENTS.join(', ')}`,
        );
      }
      if (component === 'openspec') {
        await stageNpmTarball(OPEN_SPEC_PACKAGE, path.join(staging, 'openspec'));
        sources.openspec = OPEN_SPEC_PACKAGE;
      } else if (component === 'codegraph') {
        await stageNpmTarball(CODEGRAPH_PACKAGE, path.join(staging, 'codegraph'));
        sources.codegraph = CODEGRAPH_PACKAGE;
      } else if (component === 'comet') {
        await stageNpmTarball(getProjectRoot(), path.join(staging, 'comet'), true);
        sources.comet = '@rpamis/comet';
      } else {
        sources.superpowers = await stageSuperpowers(path.join(staging, 'superpowers'));
      }
    }
```

- [x] **Step 5: 实现命令层变更**

`app/commands/bundle-offline.ts` 未知组件报错消息追加合法名：

```ts
  if (unknown.length > 0) {
    throw new Error(
      `Unknown offline component(s): ${unknown.join(', ')}. Valid components: ${OFFLINE_COMPONENTS.join(', ')}`,
    );
  }
```

`app/cli/index.ts:636` 描述更新（bundle offline 帮助文本）：

```ts
  .description('Package Comet, OpenSpec, Superpowers, and CodeGraph offline install resources')
```

- [x] **Step 6: 运行测试确认通过**

Run: `npx vitest run test/domains/external-source/bundle.test.ts test/app/bundle-offline.test.ts`
Expected: 全部 PASS（含既有 openspec/superpowers/codegraph 回归用例）。

- [x] **Step 7: 格式与 lint 检查**

Run: `pnpm format:check`（小范围也可只对改动文件）然后 `pnpm lint`
Expected: 无格式差异；eslint 与 `lint:architecture` 通过。

- [x] **Step 8: Commit**

```bash
git add domains/external-source/bundle.ts app/commands/bundle-offline.ts app/cli/index.ts test/domains/external-source/bundle.test.ts test/app/bundle-offline.test.ts
git commit -m "feat(offline): add comet component to offline bundle"
```

---

### Task 2: CI 打包与发布工作流

**Files:**
- Create: `.github/workflows/offline-bundle.yml`

**Interfaces:**
- Consumes: Task 1 产出的 `comet bundle offline`（含 `--components comet`）能力；`bin/comet.js`（import `dist/app/cli/index.js`）。
- Produces: `.github/workflows/offline-bundle.yml` —— `workflow_dispatch`（`inputs.publish` 布尔开关）+ `push: tags: ['v*']` 触发；`permissions: contents: write`；产物 `out/comet-offline-<version>.tar.gz`（含 comet 四组件）。

- [x] **Step 1: 解析 softprops/action-gh-release 的 commit SHA**

`test/repository/ci-workflows.test.ts:34` 要求所有第三方 action 必须 pin 到 40 位 commit SHA（`uses: owner/action@<40hex> # vX.Y.Z`）。解析要 pin 的版本：

```bash
git ls-remote https://github.com/softprops/action-gh-release.git refs/tags/v2.2.2
```

Expected: 输出 `<40 位十六进制 SHA>\trefs/tags/v2.2.2`。记下该 SHA（下文 `<SOFTPROPS_SHA>` 处替换）。其余 action 复用 ci.yml 的 pin：`actions/checkout@9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e0 # v7.0.0`、`pnpm/action-setup@0ebf47130e4866e96fce0953f49152a61190b271 # v6.0.9`、`actions/setup-node@820762786026740c76f36085b0efc47a31fe5020 # v7.0.0`、`actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a # v7.0.1`。

- [x] **Step 2: 创建 workflow 文件**

创建 `.github/workflows/offline-bundle.yml`，将 `<SOFTPROPS_SHA>` 替换为 Step 1 解析出的真实 SHA：

```yaml
name: Offline bundle & release

on:
  workflow_dispatch:
    inputs:
      publish:
        type: boolean
        description: 'Upload the offline bundle to a GitHub Release'
        default: false
  push:
    tags:
      - 'v*'

permissions:
  contents: write

concurrency:
  group: offline-bundle-${{ github.event_name }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  bundle:
    name: Build offline bundle
    runs-on: ubuntu-latest
    timeout-minutes: 25
    steps:
      - uses: actions/checkout@9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e0 # v7.0.0
      - uses: pnpm/action-setup@0ebf47130e4866e96fce0953f49152a61190b271 # v6.0.9
      - uses: actions/setup-node@820762786026740c76f36085b0efc47a31fe5020 # v7.0.0
        with:
          node-version: 24
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm build
      - name: Package offline bundle
        run: node bin/comet.js bundle offline ./out --components comet --components openspec --components superpowers --components codegraph
      - name: Upload offline bundle artifact
        uses: actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a # v7.0.1
        with:
          name: comet-offline-bundle
          path: out/
          if-no-files-found: error
      - name: Resolve release tag
        id: release-tag
        run: |
          if [ "${{ github.event_name }}" = "push" ]; then
            echo "tag=${{ github.ref_name }}" >> "$GITHUB_OUTPUT"
          else
            echo "tag=v$(node -p "require('./package.json').version")" >> "$GITHUB_OUTPUT"
          fi
      - name: Publish GitHub Release
        if: ${{ github.event_name == 'push' || inputs.publish }}
        uses: softprops/action-gh-release@<SOFTPROPS_SHA> # v2.2.2
        with:
          files: out/*
          tag_name: ${{ steps.release-tag.outputs.tag }}
```

行为映射（design 3.3 表）：`workflow_dispatch` + publish=true → 发布到 `v<version>` Release；publish=false → 仅 artifact；push tag `v*` → 发布到该 tag 的 Release。`--ignore-scripts` 由 Task 1 的 `createOfflineBundle` comet 分支保证（CI 不重复构建）。

- [x] **Step 3: 验证 workflow 契约**

Run: `npx vitest run test/repository/ci-workflows.test.ts`
Expected: 全部 PASS——「pins third-party actions to immutable commit SHAs」用例会遍历 `.github/workflows/*.yml`（含新文件）校验所有第三方 action 为 40 位 SHA。

再本地跑一次 actionlint（ci.yml 的 `workflow-lint` job 会在 PR 时自动覆盖新文件）：

```bash
docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:1.7.7@sha256:887a259a5a534f3c4f36cb02dca341673c6089431057242cdc931e9f133147e9 -color
```

Expected: 无 error（`on`、`if: github.event_name == 'push' || inputs.publish`、`tag_name` 表达式均合法）。

- [x] **Step 4: 格式检查与 Commit**

Run: `npx prettier --write .github/workflows/offline-bundle.yml`
然后：

```bash
git add .github/workflows/offline-bundle.yml
git commit -m "ci: add offline bundle and release workflow"
```

---

### Task 3: README 文档（先中后英）

**Files:**
- Modify: `README-zh.md`（中文先行）
- Modify: `README.md`（英文跟随）

**Interfaces:**
- Consumes: Task 1 的 CLI 描述变更（README 两处 usage 帮助块须同步更新为 `Package Comet, OpenSpec, Superpowers, and CodeGraph offline install resources`）；Task 2 的 workflow 名称与触发方式。
- Produces: README 中「CI 打包与发布」章节，说明手动触发（publish 开关）与 tag 触发的发布行为。

- [x] **Step 1: 中文 README 新增章节（README-zh.md）**

在 `README-zh.md` 的「### 打包离线包」段落末尾（usage 代码块结束之后、「### 离线安装」之前）插入：

```markdown
### CI 打包与发布

仓库提供 GitHub Actions 工作流（`.github/workflows/offline-bundle.yml`），构建通过后自动打包「Comet 本体 + 全部外部依赖」离线包，并按触发方式发布：

- **手动触发**：Actions 页面选择 `Offline bundle & release` → `Run workflow`。勾选 `publish` 会把离线包上传到 `v<version>` 的 GitHub Release；不勾选只上传 workflow artifact
- **打 tag 触发**：推送 `v*` tag（如 `v0.4.0-beta.12`）会自动构建、打包并发布到该 tag 的 Release

发布资产含 `comet-offline-<version>.tar.gz`（内含 `comet/`、`openspec/`、`superpowers/`、`codegraph/` 组件目录与 `manifest.json`）。从 Release 下载离线包后即可在离线环境用 `comet init --offline --source <离线包>` 冷启动安装。
```

同时把 `README-zh.md` 的 usage 帮助块中描述行改为：

```text
Package Comet, OpenSpec, Superpowers, and CodeGraph offline install resources
```

- [x] **Step 2: 校验中文版并 Commit**

Run: `npx vitest run test/repository/readme.test.ts && npx prettier --check README-zh.md`
Expected: 通过（readme.test.ts 断言的两个语言版本 feature 概要保持对齐，不受新增章节影响）。
然后：

```bash
git add README-zh.md
git commit -m "docs: add CI offline bundle and release usage (zh)"
```

- [x] **Step 3: 英文 README 新增章节（README.md）**

在 `README.md` 的「### Packaging the offline bundle」段落末尾（usage 代码块结束之后、「### Offline install」之前）插入：

```markdown
### CI packaging and release

The repo ships a GitHub Actions workflow (`.github/workflows/offline-bundle.yml`) that builds the offline bundle (Comet itself plus all external dependencies) after the CI build and optionally publishes it:

- **Manual trigger**: on the Actions tab, run `Offline bundle & release`. Check `publish` to upload the bundle to the `v<version>` GitHub Release; leave it unchecked to upload only a workflow artifact
- **Tag trigger**: pushing a `v*` tag (e.g. `v0.4.0-beta.12`) automatically builds, packages, and publishes to that tag's Release

Release assets include `comet-offline-<version>.tar.gz` (containing `comet/`, `openspec/`, `superpowers/`, `codegraph/` component directories and `manifest.json`). Download the offline package from the Release and cold-start install on an offline machine with `comet init --offline --source <offline-package>`.
```

同时把 `README.md` 的 usage 帮助块中描述行改为：

```text
Package Comet, OpenSpec, Superpowers, and CodeGraph offline install resources
```

- [x] **Step 4: 校验英文版并 Commit**

Run: `npx vitest run test/repository/readme.test.ts && npx prettier --check README.md`
Expected: 通过。
然后：

```bash
git add README.md
git commit -m "docs: add CI offline bundle and release usage (en)"
```

---

### Task 4: 端到端验证 + Changelog 与版本号

**Files:**
- Verify（只读，不提交）: `pnpm build` → `node bin/comet.js bundle offline ./out --components comet`
- Modify: `CHANGELOG.md`、`package.json`、`package-lock.json`、`assets/manifest.json`、`test/repository/release-metadata.test.ts`

**Interfaces:**
- Consumes: Task 1/2/3 全部产出。
- Produces: 本地端到端证据（comet 组件目录 + manifest + tarball 可安装）；版本 0.4.0-beta.12 的 changelog 与三处元数据对齐。

- [x] **Step 1: 本地端到端验证（tasks.md 3.1）**

```bash
pnpm build
node bin/comet.js bundle offline ./out --components comet
mkdir -p /tmp/offline-extract && tar -xzf ./out/comet-offline-0.4.0-beta.11.tar.gz -C /tmp/offline-extract
cat /tmp/offline-extract/manifest.json
ls /tmp/offline-extract/comet
```

Expected: `manifest.json` 的 `components` 含 `comet` 且 `sources.comet === '@rpamis/comet'`；`/tmp/offline-extract/comet/` 含 `rpamis-comet-0.4.0-beta.11.tgz`。注意：本地需先 `pnpm build`（`npm pack --ignore-scripts` 打包的是当前 checkout 的 dist）。

再验证 comet tarball 可安装（用临时 prefix 避免污染全局，postinstall 会自动执行）：

```bash
mkdir -p /tmp/comet-install-test
npm install --prefix /tmp/comet-install-test /tmp/offline-extract/comet/rpamis-comet-0.4.0-beta.11.tgz
/tmp/comet-install-test/node_modules/.bin/comet --version
```

Expected: 输出 `0.4.0-beta.11`。

- [x] **Step 2: 全量测试与静态检查**

改动跨 `domains/`、`app/`、`.github/`、README、版本元数据（高风险），按仓库规范交付前跑全量：

```bash
pnpm format:check
pnpm lint
pnpm build
pnpm test
```

Expected: 全部通过；无运行时生成物变更（本 change 未改 Classic/Native/Entry runtime 源码，无需 `pnpm build:*runtime`，但 CI 的 `check:generated` 会兜底）。

- [x] **Step 3: 版本号与元数据同步（0.4.0-beta.12）**

master 与当前分支版本均为 0.4.0-beta.11，本 change 为用户可见能力（新组件 + 新 CI），按 AGENTS.md 版本号只大一个版本：

- `package.json`：`"version": "0.4.0-beta.12"`
- `package-lock.json`：根 `"version"` 与 `packages[""].version` 均改为 `0.4.0-beta.12`
- `assets/manifest.json`：`"version": "0.4.0-beta.12"`
- `test/repository/release-metadata.test.ts:19`：期望值改为 `'0.4.0-beta.12'`

- [x] **Step 4: 写 CHANGELOG（英文，追加在顶部）**

在 `CHANGELOG.md` 顶部（`# Changelog` 段落后）新增：

```markdown
## What's Changed [0.4.0-beta.12] - 2026-08-01

### Added

- **Comet offline component**: `comet bundle offline --components comet` now packages the Comet CLI itself (a local `npm pack --ignore-scripts` of the built package), so intranet machines can cold-start install Comet from a single offline bundle. The default bundle now includes Comet plus OpenSpec, Superpowers, and CodeGraph, and unknown component names are rejected with the valid component list.
- **CI offline bundle & release**: a new `Offline bundle & release` workflow builds the full offline bundle on `workflow_dispatch` (optional `publish` switch) or `v*` tag pushes, uploads the package as a workflow artifact, and publishes it to a GitHub Release when the tag or the `publish` switch is set.
```

- [x] **Step 5: 验证元数据与提交**

Run: `npx vitest run test/repository/release-metadata.test.ts test/repository/ci-workflows.test.ts test/domains/external-source/bundle.test.ts test/app/bundle-offline.test.ts`
Expected: 全部 PASS（版本三处对齐断言 + workflow pin 断言 + comet 组件回归）。
然后：

```bash
git add CHANGELOG.md package.json package-lock.json assets/manifest.json test/repository/release-metadata.test.ts
git commit -m "release: bump version to 0.4.0-beta.12"
```
