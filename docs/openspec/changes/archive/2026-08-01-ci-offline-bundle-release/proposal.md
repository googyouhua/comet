## Why

`comet bundle offline` 目前只能打包 OpenSpec / Superpowers / CodeGraph 三个外部依赖，无法覆盖 Comet 本体——内网机器连 `comet` 命令本身都没有时，拿到离线包也无法启动安装流程。同时打包与发布完全依赖手工执行，缺少可重复的自动化路径。需要一个 CI 工作流自动打包「Comet 本体 + 全部外部依赖」并可选发布到 GitHub Release，让内网冷启动一条命令拿齐全部产物。

## What Changes

- `comet bundle offline` 的 `--components` 新增 `comet` 组件：打包时通过 `npm pack @rpamis/comet` 生成 Comet 本体 tarball，纳入离线包 `comet-offline-<version>.tar.gz`
- 新增 GitHub Actions 工作流（如 `offline-bundle.yml`）：
  - 构建通过后自动执行打包（comet + 三组件）
  - 手动触发（`workflow_dispatch`）或打 tag（如 `v*`）触发
  - 将离线包与 Comet tarball 上传为 GitHub Release 资产
- 打包与发布保持「可选」：手动触发时提供是否发布的输入开关；tag 触发时自动发布
- 默认公网行为与既有 `comet bundle offline` 手工命令保持兼容

## Capabilities

### New Capabilities

- `ci-offline-bundle-release`: 覆盖 CI 自动打包 Comet 离线资源并发布到 GitHub Release 的能力，包括 `--components comet` 组件、CI 工作流、发布触发与资产上传。

### Modified Capabilities

<!-- 全新 capability，无既有 spec 变更 -->

## Impact

- `domains/external-source/bundle.ts`：`OFFLINE_COMPONENTS` 增加 `comet`，`stageNpmTarball` 对 comet 打包 `@rpamis/comet`
- `app/commands/bundle-offline.ts` / `app/cli/index.ts`：`--components` 校验自动包含新组件（如需调整）
- `test/domains/external-source/bundle.test.ts`：新增 comet 组件打包测试
- 新增 `.github/workflows/offline-bundle.yml`：CI 打包 + Release 发布
- `docs/` 或 README：CI 发布流程使用说明（中英文）
