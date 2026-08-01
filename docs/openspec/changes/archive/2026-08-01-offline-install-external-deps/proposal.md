## Why

Comet 的 `init` / `update` 在安装外部依赖时全部硬编码公网源：OpenSpec CLI 走 `npm install -g @fission-ai/openspec@latest`，Superpowers 走 `npx skills add obra/superpowers`，CodeGraph CLI 走 `npm install -g @colbymchenry/codegraph`。在无公网或访问受限的内网环境中，这些安装步骤必然失败，导致 Comet 工作流（尤其 Classic 依赖 OpenSpec）无法初始化。

## What Changes

- `comet init` 与 `comet update` 新增 `--offline` 开关与 `--source <source>` 参数，离线模式下外部依赖改为从指定的替代源安装
- `--source` 支持多种来源形态：本地 git 镜像地址（如本地 GitLab）、本地已 clone 的仓库目录、npm 私有 registry、Comet 生成的独立离线包文件
- 新增 Comet 命令用于打包离线资源，产出独立离线包文件，供离线机器直接使用
- 默认行为完全不变：不传 `--offline` / `--source` 时仍走公网源，向后兼容
- `doctor` 增加对离线源配置与离线包完整性的诊断提示

## Capabilities

### New Capabilities

- `offline-external-install`: 覆盖 Comet 外部依赖（OpenSpec CLI、Superpowers、CodeGraph CLI）的离线安装能力，包括来源解析（镜像/本地目录/私有 registry/离线包）、`--offline` / `--source` 参数、离线包打包命令与来源诊断。

### Modified Capabilities

<!-- 全新 capability，无既有 spec 变更 -->

## Impact

- `app/cli/index.ts`：`init` / `update` 命令注册新增 `--offline`、`--source` 参数
- `app/commands/init.ts`、`app/commands/update.ts`：参数透传与离线安装流程分支
- `app/commands/i18n.ts`：新增中英文提示文案
- `domains/integrations/openspec.ts`：`ensureOpenSpecCli` 的 npm 源可配置化
- `domains/integrations/superpowers.ts`：`buildSuperpowersInstallCommand` 系列由固定 `obra/superpowers` 改为可配置源
- `domains/integrations/codegraph.ts`：`ensureCodegraphCli` 的 npm 源可配置化
- 新增离线包打包能力（打包命令与离线包格式解析）
- `docs/` 或 README：离线安装使用说明（中英文）
