# offline-external-install Specification

## Purpose
提供 Comet 外部依赖（OpenSpec CLI、Superpowers、CodeGraph CLI）的离线安装能力，支持通过本地镜像、本地目录、npm 私有 registry 或独立离线包在无公网环境下安装外部依赖。
## Requirements
### Requirement: 离线安装开关与来源参数

`comet init` 与 `comet update` SHALL 支持 `--offline` 开关与 `--source <source>` 参数。`--offline` 模式下外部依赖 MUST NOT 访问公网源，改为从 `--source` 指定的替代源安装。

#### Scenario: 显式指定离线源

- **WHEN** 用户运行 `comet init --offline --source <mirror>`
- **THEN** Comet 从 `<mirror>` 安装 OpenSpec CLI、Superpowers 与 CodeGraph CLI，且不访问公网 npm registry 或 GitHub

#### Scenario: 未传参数保持公网行为

- **WHEN** 用户运行 `comet init` 且不传 `--offline` / `--source`
- **THEN** Comet 按原有流程从公网源安装外部依赖

#### Scenario: 离线模式缺少来源

- **WHEN** 用户运行 `comet init --offline` 但未提供 `--source`
- **THEN** Comet 报错并提示提供来源，且不尝试公网安装

### Requirement: 支持多种来源形态

`--source` SHALL 指向镜像根目录或清单文件，内部组织各外部依赖（OpenSpec CLI、Superpowers、CodeGraph CLI）各自的镜像来源。镜像根目录 SHALL 支持按 `superpowers/`、`openspec/`、`codegraph/` 子目录结构或内部 `sources.yaml` 声明各依赖镜像地址；清单文件（`.yaml`/`.yml`/`.json`）SHALL 以声明式方式列出各依赖的镜像地址；离线包（`.tar.gz`）SHALL 作为打包好的镜像根目录使用。各依赖的镜像来源值 SHALL 支持以下形态：本地 git 镜像地址（如 GitLab URL）、本地已 clone 的仓库目录、npm 私有 registry 地址、本地 tarball。

#### Scenario: 镜像根目录按子目录结构安装

- **WHEN** 用户以 `--source /opt/comet-mirror/`（内含 `superpowers/`、`openspec/`、`codegraph/` 子目录）运行 `comet init --offline`
- **THEN** 各外部依赖分别从对应子目录安装，而非默认公网源

#### Scenario: 镜像根目录含 sources.yaml

- **WHEN** 用户以 `--source /opt/comet-mirror/` 运行 `comet init --offline`，且该目录存在 `sources.yaml`
- **THEN** Comet 优先按 `sources.yaml` 声明的各依赖镜像地址安装

#### Scenario: 清单文件声明镜像

- **WHEN** 用户以 `--source /path/to/sources.yaml` 运行 `comet init --offline`
- **THEN** Comet 按清单中声明的各依赖镜像地址安装

#### Scenario: 本地 GitLab 镜像安装 Superpowers

- **WHEN** Superpowers 的镜像来源为 `<gitlab-mirror-url>`
- **THEN** Superpowers 从 `<gitlab-mirror-url>` 克隆安装，而非 `npx skills add obra/superpowers` 的默认 GitHub 地址

#### Scenario: 本地仓库目录安装

- **WHEN** 某依赖的镜像来源为本地已 clone 的仓库目录
- **THEN** Comet 直接使用该目录中的内容安装对应依赖

#### Scenario: npm 私有 registry 安装 OpenSpec CLI

- **WHEN** OpenSpec CLI 的镜像来源为 npm 私有 registry 地址
- **THEN** OpenSpec CLI 通过该 registry 安装，而非默认 npm registry

#### Scenario: 离线包文件安装

- **WHEN** 用户以 `--source <offline-bundle-file>` 运行 `comet init --offline`
- **THEN** Comet 从离线包中解包并安装全部外部依赖，全程不联网

### Requirement: 离线资源打包命令

Comet SHALL 提供一条命令用于打包离线资源，产出独立的离线包文件，供离线环境安装使用。

#### Scenario: 打包离线资源

- **WHEN** 用户运行 Comet 的离线打包命令
- **THEN** Comet 生成包含 OpenSpec CLI、Superpowers 与 CodeGraph CLI 离线资源的独立离线包文件，并输出其路径

#### Scenario: 使用打包产物离线安装

- **WHEN** 用户将该离线包文件拷贝到无公网机器，并以 `--source <offline-bundle-file>` 运行 `comet init --offline`
- **THEN** Comet 完成全部外部依赖安装

### Requirement: 离线安装诊断

`comet doctor` SHALL 在配置了离线来源或使用了离线包时报告来源与离线包的完整性状态。

#### Scenario: 离线包缺失或损坏

- **WHEN** 用户配置的离线包文件不存在、格式非法或内容不完整
- **THEN** `comet doctor` 报告该离线来源不可用，并给出修复提示

