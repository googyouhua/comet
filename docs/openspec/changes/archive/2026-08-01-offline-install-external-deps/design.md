## Context

Comet 的 `init` / `update` 在安装外部依赖时硬编码公网源（见 proposal.md - Why）：

- OpenSpec CLI：`npm install -g @fission-ai/openspec@latest`（`domains/integrations/openspec.ts` 的 `ensureOpenSpecCli`）
- Superpowers：`npx skills add obra/superpowers`（`domains/integrations/superpowers.ts` 的 `buildSuperpowersInstallCommand` 及 Lingma/ZCode/MimoCode stage 命令）
- CodeGraph CLI：`npm install -g @colbymchenry/codegraph`（`domains/integrations/codegraph.ts` 的 `ensureCodegraphCli`）

`skills` CLI 的 `add` 接受完整 git URL 作为 source（`owner/repo` 会被解析为 `https://github.com/owner/repo.git`），因此传本地 GitLab 镜像 URL 可直接复用现有 skills CLI 流程。npm 全局安装则可通过 `--registry` 指定私有 registry，或直接安装本地 tarball。

## Goals / Non-Goals

**Goals:**

- `--offline` + `--source` 覆盖 OpenSpec CLI、Superpowers、CodeGraph CLI 三类外部依赖的安装
- 支持四种来源形态：本地 git 镜像（GitLab URL）、本地已 clone 目录、npm 私有 registry、独立离线包文件
- 提供打包命令生成独立离线包，供内网机器离线安装
- 默认公网行为完全不变，向后兼容

**Non-Goals:**

- 不改变 Comet 自有技能（Comet 自身 skills）的安装来源——本次聚焦三类外部依赖
- 不实现自动断网探测（`--offline` 由用户显式声明）
- 不做来源内容校验之外的签名/加密校验

## Decisions

### 1. `--source` 指向镜像根目录或清单文件

外部依赖包含多个不同来源的仓库（OpenSpec CLI / Superpowers 为 Git 仓库，CodeGraph CLI 为 npm 包），单一 `--source` 参数无法直接表达「每个依赖各自的镜像地址」。因此 `--source` 指向**镜像根目录**或**清单文件**，内部按约定结构组织各依赖来源：

**形态 A：镜像根目录**

```
--source /opt/comet-mirror/
├── sources.yaml            # 可选，声明各依赖的镜像地址；缺省时按子目录结构推断
├── superpowers/            # 已同步的 superpowers 仓库快照或 .claude/skills 内容
├── openspec/               # openspec 仓库快照或 npm tarball 清单
└── codegraph/              # codegraph 仓库快照或 npm tarball 清单
```

**形态 B：清单文件**（单文件声明式）

```
--source /path/to/sources.yaml

sources.yaml:
  superpowers: git@gitlab.example.com:org/superpowers.git
  openspec: npm://registry.example.com
  codegraph: file:///opt/mirrors/codegraph
```

解析规则：`--source` 指向目录时按镜像根目录推断（优先读内部 `sources.yaml`，其次按 `superpowers/`、`openspec/`、`codegraph/` 子目录结构）；指向 `.yaml`/`.yml`/`.json` 文件时作为清单解析；指向 `.tar.gz` 时作为离线包解析。判别不明确时报错并列出支持的来源格式，不猜测。

**备选**：`--source` 可重复传入并带依赖标签（`--source openspec=npm://... --source superpowers=git://...`）。被否决——用户已确认采用镜像根目录/清单文件形态，且单参数对脚本与文档更友好。

### 1a. 统一来源抽象 `ExternalSource`

新增 `ExternalSource` 类型抽象各依赖的来源值，由 `--source` 解析出的镜像根目录/清单内容映射得到：

```
来源值                              → 该依赖的安装方式
git@gitlab.example.com:org/repo.git → git 镜像 URL（skills add 传完整 git URL）
/opt/mirrors/xxx                     → 本地已 clone 目录
npm://registry.example.com           → npm 私有 registry（npm install --registry）
file:///opt/mirrors/xxx              → 本地 tarball/目录
```

每个依赖（openspec/superpowers/codegraph）解析出一个来源值；未在镜像中声明的依赖保持默认公网安装（或在 `--offline` 下报错）。

### 2. 各依赖的离线获取策略

按依赖能力分派来源：

| 依赖 | 默认公网 | 离线来源形态 |
|------|---------|-------------|
| OpenSpec CLI | `npm install -g @fission-ai/openspec@latest` | npm registry：追加 `--registry <source>`；本地目录/离线包：解出 tarball 后 `npm install -g <path>/openspec-*.tgz` |
| Superpowers | `npx skills add obra/superpowers` | git 镜像：`npx skills add <gitlab-url>`；本地目录/离线包：把目录内仓库以 `file://` 形式交给 skills CLI（若不支持 file source 则直接复制其 `.claude/skills/` 到目标平台） |
| CodeGraph CLI | `npm install -g @colbymchenry/codegraph` | 同 OpenSpec CLI 策略 |

三类依赖的安装入口（`ensureOpenSpecCli`、`buildSuperpowersInstallCommand` 系列、`ensureCodegraphCli`）接收解析后的来源，未配置来源时保持现有公网命令不变。

### 3. 离线包格式与打包命令

新增打包命令生成独立离线包（独立文件，不随 npm 包分发）。离线包为 tar.gz 归档，结构：

```
comet-offline-<version>.tar.gz
├── manifest.json          # 包版本、组件清单、来源与校验信息
├── openspec/              # npm pack 产物 openspec-*.tgz（含依赖）
├── superpowers/           # 仓库快照或已安装的 skills 内容
└── codegraph/             # npm pack 产物 codegraph-*.tgz（含依赖）
```

打包命令名称采用 `comet bundle offline`（复用既有 `bundle` 命令组，避免新增顶层命令），子命令 `comet bundle offline <out-dir>`。

**备选**：新增独立顶层命令 `comet export offline`。被否决——`bundle` 命令组已是 Comet 的产物打包语义归属，且 CLI 已有大量子命令，不宜再增顶层入口。

### 4. 参数与配置透传

- `app/cli/index.ts`：`init` / `update` 增加 `--offline` 与 `--source <source>` 选项
- `InitOptions` / `UpdateOptions` 增加 `offline?`、`source?` 字段
- `--offline` 与 `--source` 同时生效；`--offline` 无 `--source` 时报错
- `doctor` 校验离线来源存在性/完整性并给出诊断

### 5. 复用 skills CLI 的 git URL 能力

已验证 `skills add` 接受完整 git URL。对 git 镜像来源，直接传镜像 URL，保留 `-y`、`--agent`、`-g` 等既有参数组合；对本地目录/离线包来源，优先探测 `file://` source 支持，不支持时回退为直接复制 skills 内容（Superpowers 安装本身最终就是把内容复制到各平台 skills 目录，stage 流程已有先例）。

## Risks / Trade-offs

- **本地目录/离线包来源下 skills CLI 对 `file://` 支持不确定** → 打包命令保留仓库原始目录结构与已安装 skills 两种形态；安装侧优先用 CLI，失败则回退直接复制，两类结果都计入安装报告
- **离线包体积较大（含 npm tarball 依赖）** → manifest 记录逐组件来源与版本，允许用户只打包所需组件（`--components openspec,superpowers`）
- **`--source` 判别歧义**（如本地目录名恰好像 git URL）→ 判别采用优先级与显式校验，歧义时报错而非猜测
- **npm 私有 registry 凭证** → 沿用 npm 既有 `--registry` 与 .npmrc 机制，Comet 不新增凭证存储
- **离线包内容过期** → manifest 记录打包时间与来源 commit/版本，`doctor` 提示过期

## Migration Plan

- 纯增量变更，默认路径不变，无需迁移既有安装
- 新命令与参数随 Comet 版本发布，无破坏性变更
- 回滚：仅需退回旧版本 Comet，无残留状态

## Open Questions

无——来源形态、命令归属、参数语义均已在上文决策中确定，且不影响 specs 与任务拆分。
