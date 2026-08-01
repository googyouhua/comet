## 1. 来源抽象与参数透传

- [ ] 1.1 在 `domains/` 新增 `ExternalSource` 抽象模块：镜像根目录/清单/离线包解析、`sources.yaml` 与子目录结构推断、各依赖来源值解析与校验
- [ ] 1.2 `app/cli/index.ts`：`init` / `update` 增加 `--offline` 与 `--source <source>` 选项
- [ ] 1.3 `InitOptions` / `UpdateOptions` 增加 `offline?`、`source?` 字段，`--offline` 无 `--source` 时报错
- [ ] 1.4 参数透传到三类外部依赖安装入口（`installOpenSpec`、`installSuperpowersForPlatforms`、`installCodegraph`）

## 2. 各外部依赖离线安装

- [x] 2.1 镜像根目录/清单的 `sources.yaml` 解析与子目录结构推断
- [x] 2.2 `ensureOpenSpecCli`：支持 npm registry 来源（追加 `--registry`）与本地 tarball/目录来源（`npm install -g <path>.tgz`）
- [x] 2.3 `buildSuperpowersInstallCommand` 系列：git 镜像来源传镜像 URL；本地目录来源优先 `file://`，不支持则回退直接复制 skills 内容
- [x] 2.4 `ensureCodegraphCli`：支持 npm registry 来源与本地 tarball/目录来源
- [ ] 2.5 未配置来源时保持既有公网命令不变；`--offline` 下未声明来源的依赖报错

## 3. 离线包打包命令

- [ ] 3.1 新增 `comet bundle offline <out-dir>` 命令：打包 OpenSpec/Superpowers/CodeGraph 离线资源（npm pack tarball + 仓库快照）
- [x] 3.2 生成 `manifest.json`：包版本、组件清单、来源与校验信息、打包时间
- [x] 3.3 支持 `--components` 选择打包哪些组件
- [ ] 3.4 离线安装侧：解包离线包到临时目录并按其清单安装各依赖

## 4. 诊断与文档

- [x] 4.1 `doctor` 校验离线来源存在性/完整性并输出诊断
- [x] 4.2 新增中英文 i18n 文案
- [ ] 4.3 README 离线安装使用说明（先中文后英文）
- [ ] 4.4 测试：来源解析、各依赖离线安装、离线包打包/安装、参数校验、默认公网回归
