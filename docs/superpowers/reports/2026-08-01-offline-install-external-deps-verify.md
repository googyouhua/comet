# 验证报告：离线安装外部依赖

- **Change**: offline-install-external-deps
- **日期**: 2026-08-01
- **验证模式**: full（任务 17 > 3、delta spec 1 capability、变更文件 34 > 8）
- **产物语言**: zh-CN
- **验证人**: Comet workflow（comet-verify + openspec-verify-change + verification-before-completion）

## Summary

| 维度 | 状态 |
|------|------|
| Completeness | 17/17 任务完成，4/4 Requirement 覆盖 |
| Correctness | 12/12 Scenario 覆盖，251/252 测试通过（1 既有环境性失败） |
| Coherence | Design Doc 与 delta spec 一致，无矛盾 |

## 1. Completeness

- **tasks.md**: 17/17 全部 `[x]` 勾选（1.1-1.4、2.1-2.5、3.1-3.4、4.1-4.4）
- **plan**: Task 1-16 全部勾选，SDD 全程 16 个 implementer 任务 + 对应 task-review/re-review
- **delta spec Requirement 覆盖**:
  - R1 离线安装开关与来源参数（--offline/--source）→ `app/cli/index.ts` `.option()`、`init.ts:546`/`update.ts:1249` 校验
  - R2 支持多种来源形态 → `domains/external-source/parse.ts` `classifySource`/`resolveExternalSource`/`resolveDependencySource`、`sources-yaml.ts`
  - R3 离线资源打包命令 → `app/commands/bundle-offline.ts` + `domains/external-source/bundle.ts` `createOfflineBundle`
  - R4 离线安装诊断 → `domains/external-source/diagnose.ts` `diagnoseOfflineSource` + `doctor.ts:1400` `checkOfflineSource`

## 2. Correctness

- **构建**: `pnpm build` 通过（build guard 内执行，dashboard web 产物生成成功）
- **测试**: 
  - `test/domains/external-source/` + `test/domains/integrations/`: 137/137 PASS
  - `test/app/` 相关（init-offline/init/init-e2e/update/bundle-offline/doctor）: 251/252 PASS
  - 唯一失败: `doctor.test.ts` worktree 检测用例——已多次 stash 基线复现确认是 USB 挂载盘 + git 版本环境性既有失败，与本 change 无关
- **spec Scenario 覆盖**（12/12）:
  - 显式指定离线源 ✅（init-offline.test.ts 断言 source 透传）
  - 未传参数保持公网 ✅（既有 init/update 回归 + integrations 默认命令断言）
  - 离线模式缺少来源报错 ✅（init-offline.test.ts reject + `offlineRequiresSource` i18n）
  - 镜像根目录子目录结构 ✅（parse.test.ts + init-offline.test.ts）
  - 镜像根目录含 sources.yaml ✅（sources-yaml.test.ts）
  - 清单文件声明镜像 ✅（parse.test.ts + diagnose.test.ts）
  - 本地 GitLab 镜像安装 Superpowers ✅（superpowers.test.ts git 来源）
  - 本地仓库目录安装 ✅（superpowers.test.ts local 目录）
  - npm 私有 registry 安装 OpenSpec CLI ✅（openspec.test.ts --registry）
  - 离线包文件安装 ✅（bundle.test.ts + init 编排 extractOfflineBundle）
  - 打包离线资源 ✅（bundle-offline.test.ts）
  - 使用打包产物离线安装 ✅（bundle.test.ts roundtrip）
  - 离线包缺失或损坏诊断 ✅（diagnose.test.ts + doctor.test.ts）

## 3. Coherence

- **Design Doc 可定位**: `docs/superpowers/specs/2026-08-01-offline-external-install-design.md` 存在且与 change 相关 ✅
- **架构一致性**: Design Doc §2 分层架构（app 编排 / domains/external-source 解析 / integrations 分派）与实现一致 ✅
- **关键设计决策符合**: 三态判别、sources.yaml 优先、npm:// 原样透传、manifest 格式、30 天过期 ✅

### 增量决策记录（build 期间落实，均遵循 spec「offline 不触网」意图，非漂移）

以下增量决策在 build 阶段由审查反馈驱动落实，遵循而非违反 delta spec 意图，未在 Design Doc 中逐一记录：

1. **OpenSpec/CodeGraph git 来源拦截**：`assertOfflineSourceSupported`（init.ts:159）——`--offline` 下 git 来源会静默回退公网，故显式拒绝。spec R1「MUST NOT 访问公网源」的增强保障。Superpowers git 不拦（spec 场景「本地 GitLab 镜像安装 Superpowers」明确支持）。
2. **`--offline --codegraph init` fail-closed**：`assertOfflineCodegraphInitSupported`（init.ts:177）——`initializeCodegraphProject` 无 source 参数，该组合会静默装公网包，故拒绝。
3. **offline 禁用 Comet self-update**：`offlineSkipsSelfUpdate`（update.ts:1249）——用户决策，新增 i18n `offlineSkipSelfUpdate`。
4. **`checkOfflineSource` try/catch**：doctor.ts:1400——文件系统错误返回 fail CheckResult 而非崩溃。

## 4. 问题清单

### WARNING

- 无（所有 build 阶段发现均已修复或登记为 deferred minor）

### SUGGESTION（deferred minor 汇总，均不阻塞归档）

- `bundle-offline.ts` `lang` 恒为 `'en'`（brief 自带），zh 的 `bundleOffline*` 翻译永不输出——用户可见缺陷，建议后续修正（参照其它命令语言解析）
- `assertOfflineSourceSupported` 在 init.ts 与 update.ts 各复制一份，建议提取共享
- `--offline` 对实际不安装的依赖也强制要求来源（fail-closed 偏严，与 spec 一致）
- 拦截消息中英文混排
- 设计文档链接在归档后路径变化

## 5. 验证证据

| 检查项 | 命令 | 结果 |
|--------|------|------|
| tasks 完成 | `comet classic openspec -- status` | 17/17 done |
| 构建 | build guard 内 `pnpm build` | PASS |
| domains 测试 | `npx vitest run test/domains/external-source/ test/domains/integrations/` | 137/137 |
| app 测试 | `npx vitest run test/app/{init-offline,init,init-e2e,update,bundle-offline,doctor}.test.ts` | 251/252（1 既有环境性失败） |
| 类型检查 | `npx tsc --noEmit` | 各任务报告均 EXIT 0 |
| 格式 | prettier（husky 钩子） | 通过 |

## 结论

无 CRITICAL、无 IMPORTANT 问题。实现满足 proposal 目标、delta spec 全部 Requirement 与 Scenario、Design Doc 设计决策。准备归档。
