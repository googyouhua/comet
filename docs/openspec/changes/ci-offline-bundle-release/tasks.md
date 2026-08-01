## 1. comet 组件纳入离线包

- [x] 1.1 `domains/external-source/bundle.ts`：`OFFLINE_COMPONENTS` 追加 `'comet'`，复用 `stageNpmTarball` 打包 `@rpamis/comet`，sources 记录 `comet: '@rpamis/comet'`
- [x] 1.2 测试：`bundle.test.ts` 新增 comet 组件用例——`--components comet` 生成含 `comet/` 组件目录与 manifest components 含 comet；缺省打包含全部四组件；`bogus` 组件名报错并列出合法名（含 comet）

## 2. CI 打包与发布工作流

- [ ] 2.1 新增 `.github/workflows/offline-bundle.yml`：`workflow_dispatch`（输入 `publish` 开关）+ `push: tags: ['v*']` 触发
- [ ] 2.2 工作流步骤：checkout → pnpm setup → install → `pnpm build` → 打包 `comet bundle offline ./out --components comet --components openspec --components superpowers --components codegraph` → 上传 workflow artifact
- [ ] 2.3 发布逻辑：tag 触发自动发布 GitHub Release；手动触发 `publish=true` 时发布，`false` 时仅 artifact；权限 `contents: write`

## 3. 文档与验证

- [ ] 3.1 验证：本地跑 `comet bundle offline ./out --components comet`，确认离线包含 `comet/` 组件目录、manifest 正确、`npm install -g <comet tarball>` 可安装
- [ ] 3.2 README-zh.md / README.md 新增 CI 打包发布使用说明（先中文后英文）
