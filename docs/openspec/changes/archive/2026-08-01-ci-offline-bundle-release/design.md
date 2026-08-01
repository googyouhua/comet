# 设计：CI 离线打包与 Release 发布

## Context

`comet bundle offline`（见 proposal.md - Why）目前打包 openspec/superpowers/codegraph 三组件，手工执行。本设计增加 `comet` 组件纳入离线包，并新增 GitHub Actions 工作流自动打包 + 可选发布到 GitHub Release。

## Goals / Non-Goals

**Goals**
- `--components comet` 打包 Comet 本体 tarball 进离线包
- 新增 CI 工作流：构建 → 打包（comet + 三组件）→ 可选发布 GitHub Release
- 手动触发 + tag 触发两种方式

**Non-Goals**
- 不改变 `comet bundle offline` 既有手工命令的默认行为
- 不做 npm publish（Comet 本体仍走既有发布流程；离线包只发 GitHub Release）
- 不处理离线包在 CI 外的签名/校验增强

## Decisions

### D1: comet 组件复用现有 npm pack 流程

`domains/external-source/bundle.ts` 已有 `stageNpmTarball(pkg, dir)`（openspec/codegraph 用）。新增 `comet` 组件复用同一函数打包 `@rpamis/comet`，`OFFLINE_COMPONENTS` 常量追加 `'comet'`。sources 记录 `comet: '@rpamis/comet'`。

- 备选：单独脚本 npm pack comet。弃用——复用 stageNpmTarball 保持 manifest/sources 一致性，且改动最小。

### D2: 新独立 workflow 文件

新增 `.github/workflows/offline-bundle.yml`，不复用 `ci.yml`（ci.yml 是 PR 质量门禁，职责不同）。

- 触发：`workflow_dispatch`（输入含 `publish: boolean`）+ `push: tags: ['v*']`
- 步骤：checkout → pnpm setup → install → build → 跑 `node bin/comet.js bundle offline ./out --components comet --components openspec --components superpowers --components codegraph` → 上传 artifact
- 发布：`softprops/action-gh-release`（tag 触发自动建 Release 上传资产；手动触发 publish=true 时创建 pre-release 或普通 Release）
- 权限：`contents: write`（Release 上传需要）

### D3: 发布「可选」语义

- 手动触发：输入开关 `publish`（默认 false）。true → 上传 GitHub Release；false → 只上传 workflow artifact
- tag 触发：自动发布（tag 本身就是发布信号）

### D4: 构建产物确定性与 manifest

沿用既有 `createOfflineBundle`，版本号取 `getCurrentVersion()`。CI 中构建产物与本地构建保持一致（`pnpm build` 后打包）。

## Risks / Trade-offs

- **离线包含 comet 本体体积增大** → `--components` 可只选所需组件；Release 资产分文件列出
- **GitHub Release token 权限** → `contents: write` 最小授权，action 版本 pin 与既有 workflows 一致
- **tag 触发重复发布** → 工作流对既有 tag 幂等（同名 Release 覆盖为 draft 或跳过），文档说明
- **CI 打包依赖真实公网 npm 拉取** → 这是「有网环境打包」场景，符合设计初衷（内网安装才用产物）

## Migration Plan

- 合并后即可使用：先手动触发一次验证打包，再打 tag 验证自动发布
- 回滚：删除 workflow 文件或从 tag 删除 Release 资产即可，不影响既有 bundle 命令

## Open Questions

- 无（tag 命名规范、Release 名称格式等可在实现时按仓库既有约定确定）
