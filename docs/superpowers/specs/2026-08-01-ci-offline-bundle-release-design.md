---
comet_change: ci-offline-bundle-release
role: technical-design
canonical_spec: openspec
archived-with: 2026-08-01-ci-offline-bundle-release
status: final
---

# CI 离线打包与 Release 发布 — 技术设计

## 1. 背景与目标

`comet bundle offline`（见 proposal.md - Why）目前只打包 OpenSpec/Superpowers/CodeGraph 三组件，且打包发布依赖手工。本设计（1）为离线包增加 `comet` 组件，让内网机器拿到离线包即可冷启动安装 Comet 本体；（2）新增 GitHub Actions 工作流自动打包并可选发布到 GitHub Release。

## 2. 架构

```
.github/workflows/offline-bundle.yml
   │ workflow_dispatch (publish 开关) + push tags ['v*']
   ▼
checkout → pnpm install → pnpm build
   ▼
comet bundle offline ./out --components comet --components openspec --components superpowers --components codegraph
   ▼  (产出 comet-offline-<version>.tar.gz)
upload artifact (+ softprops/action-gh-release 发布到 Release)
```

`domains/external-source/bundle.ts` 的组件分支扩展：comet → `stageNpmTarball(<本地项目根>, ...)`。

分层不变：`domains/external-source/` 负责打包逻辑，CI 只做编排与发布。

## 3. 关键设计

### 3.1 comet 组件打包（本地 pack 当前代码）

复用 `stageNpmTarball(packageSpec, stagingDir)`，向 `createOfflineBundle` 传入**当前项目本地根路径**作为 comet 的 packageSpec：

- `npm pack <本地根路径> --ignore-scripts`：跳过 `prepare` 钩子（prepare 会跑 husky + build.js，避免打包时重复构建）
- 打包的是当前 checkout 的 `dist/`（`package.json` 的 `files` 已含 dist/bin/assets/eval）
- `OFFLINE_COMPONENTS` 常量追加 `'comet'`；`createOfflineBundle` 组件分支加 `component === 'comet'` → 打包本地根，`sources.comet` 记录本地路径
- **前置条件**：本地已构建（CI 里 `pnpm build` 在前；本地用户需先 build，否则打到旧 dist）

`getProjectRoot()`：从当前模块位置向上定位 package.json 根（或复用 `platform/paths` 已有能力）。

### 3.2 CI 工作流（独立文件）

`.github/workflows/offline-bundle.yml`：

```yaml
name: Offline bundle & release
on:
  workflow_dispatch:
    inputs:
      publish: { type: boolean, description: 'Upload to GitHub Release', default: false }
  push:
    tags: ['v*']

permissions:
  contents: write   # Release 上传需要

jobs:
  bundle:
    steps:
      - checkout / pnpm setup / node setup
      - pnpm install --frozen-lockfile
      - pnpm build
      - run: node bin/comet.js bundle offline ./out --components comet --components openspec --components superpowers --components codegraph
      - uses: actions/upload-artifact (offline package)
      - if: (tag) || (inputs.publish)
        uses: softprops/action-gh-release
          files: out/*
          tag: (tag 触发用 GITHUB_REF; 手动触发用创建的新 tag 或 latest)
```

action 版本 pin 方式与 ci.yml 一致（commit SHA + # 注释版本）。

### 3.3 发布「可选」语义

| 触发 | 发布行为 |
|------|---------|
| `workflow_dispatch` + publish=true | 上传 GitHub Release（softprops action，tag 取 `v<version>` 或 latest） |
| `workflow_dispatch` + publish=false | 只上传 workflow artifact |
| push tag `v*` | 自动发布到该 tag 的 Release |

### 3.4 版本一致性

- 离线包文件名 `comet-offline-<version>.tar.gz`，`version = getCurrentVersion()`（package.json version）
- 离线包内 comet tarball 为 `rpamis-comet-<version>.tgz`（本地 pack 产物）
- 手动触发发布时 Release tag 使用 `v<version>`，保证与离线包版本一致

## 4. 测试策略

- 单元：`bundle.test.ts` 新增 comet 组件用例——`--components comet` 生成含 `comet/` 组件目录与 manifest components 含 comet；缺省打包含四组件；`bogus` 组件名报错且合法名列表含 comet
- 集成：workflow 通过 actionlint（ci.yml 的 workflow-lint job 已覆盖所有 workflow）；本地验证 `comet bundle offline ./out --components comet` 后 tarball 可 `npm install -g` 安装
- 回归：既有 openspec/superpowers/codegraph 打包测试不破坏

## 5. 风险与缓解

- **本地 pack 需先 build** → CI 强制 `pnpm build` 步骤；README 说明本地使用需先构建
- **离线包体积增加 ~4MB** → `--components` 可选择性打包；Release 资产独立列出
- **prepare 钩子被触发导致重复构建** → `--ignore-scripts` 跳过
- **tag 重复触发发布** → softprops action 对同名 tag/Release 幂等处理（draft 或覆盖，文档说明）
- **手动触发发布的 tag 语义** → 使用 `v<version>` 规范 tag，保证与离线包版本对应

## 6. 迁移与回滚

- 合并后：先手动触发一次（publish=false）验证打包，再打 `v*` tag 验证自动发布
- 回滚：删除 workflow 文件或删除 Release 资产，不影响既有 `comet bundle offline` 手工命令
