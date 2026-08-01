# ci-offline-bundle-release Specification

## Purpose
提供 CI 自动打包 Comet 离线资源并发布到 GitHub Release 的能力，使内网环境通过一条命令/一个 Release 资产拿齐 Comet 本体与全部外部依赖。
## Requirements
### Requirement: 离线包支持 comet 组件

`comet bundle offline` SHALL 支持 `--components comet`，将 Comet 本体（npm pack `@rpamis/comet` 产物）纳入离线包 `comet-offline-<version>.tar.gz`。

#### Scenario: 打包 comet 组件

- **WHEN** 用户运行 `comet bundle offline ./out --components comet`
- **THEN** 生成的离线包内包含 Comet 本体 tarball（`comet/` 组件目录），且 manifest 的 components 列表包含 `comet`

#### Scenario: 缺省打包包含 comet

- **WHEN** 用户运行 `comet bundle offline ./out` 且不传 `--components`
- **THEN** 生成的离线包同时包含 `comet`、`openspec`、`superpowers`、`codegraph` 全部组件

#### Scenario: 非法组件名

- **WHEN** 用户运行 `comet bundle offline ./out --components bogus`
- **THEN** 命令报错并列出合法组件名（含 `comet`），不生成离线包

### Requirement: CI 打包与 GitHub Release 发布

仓库 SHALL 提供 GitHub Actions 工作流，在 CI 构建通过后自动打包离线资源，并可按触发方式发布到 GitHub Release。

#### Scenario: 手动触发打包并发布

- **WHEN** 用户通过 `workflow_dispatch` 手动触发该工作流且选择发布
- **THEN** 工作流完成构建与打包，并将离线包与 Comet tarball 上传为 GitHub Release 资产

#### Scenario: 手动触发仅打包不发布

- **WHEN** 用户通过 `workflow_dispatch` 手动触发该工作流且选择不发布
- **THEN** 工作流只生成打包产物并上传为 workflow artifact，不创建 Release

#### Scenario: tag 触发自动发布

- **WHEN** 用户推送形如 `v*` 的 tag
- **THEN** 工作流自动完成构建、打包并发布到对应 tag 的 GitHub Release

#### Scenario: 默认公网行为不变

- **WHEN** 用户不配置任何离线发布流程（不触发该工作流）
- **THEN** `comet bundle offline` 的手工命令行为与既有版本保持一致

