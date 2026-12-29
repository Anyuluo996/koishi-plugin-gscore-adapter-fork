# koishi-plugin-gscore-adapter-fork 开发约束

> 面向 AI 助手与开发者的仓库约束。改动前先读本文档；与本文件冲突的做法需要先改文档再改代码。

## 仓库与包信息

- **npm 包**: `koishi-plugin-gscore-adapter-fork`（无 scope，早柚核心适配器 fork）
- **默认分支**: `main`
- **构建**: `npm run build`（= `tsc -b && vite build`，插件自带 vite 7 + @vitejs/plugin-vue）——产物 `lib/`（服务端）+ `dist/index.js`（控制台客户端）
- **测试**: 发版前跑通构建即为门槛（本仓库无独立测试套件）

## 构建约束（重要）

- **禁止用 yakumo 的 `yarn build gscore-adapter` 构建本插件**：工作区内嵌 vite 5（CJS）会加载本插件自有 `vite.config.ts` 并因 require ESM vite 7 崩溃，且 `emptyOutDir` 会先清空 dist 导致产物丢失（失败后须重建）。
- **typescript 必须保留在 devDependencies**（`^5.9.3`）：本地构建蹭工作区根 hoist 能跑，CI 独立检出没有 hoist，缺了会报 `tsc: not found`（2026-12-29 已踩过，commit 1952d07）。

## 分支与提交规范

- 功能走 `feat/*`、修复走 `fix/*` 分支，`--no-ff` 合并回 `main`；merge commit 描述分支内容。
- Conventional Commits（feat/fix/chore/docs/ci），**版本号写进 commit message**。
- 不主动 bump 版本或提交推送，仅在用户明确要求时执行。

## 发布流程（npm Trusted Publishing / OIDC）

发布由 GitHub Actions（`.github/workflows/publish.yml`）全自动完成：**无 npm token、无 2FA 交互**。

```bash
# 1. bump package.json 版本
# 2. 提交（版本号写进 message）
git commit -m "fix: ... (X.Y.Z)"
# 3. 打 tag（必须与 package.json version 一致，v 前缀，不一致 CI 直接失败）
git tag vX.Y.Z
# 4. 推送（含 tag）
git push origin main --tags
```

CI 链路：npm 钉 11.15.0（支持 OIDC 且兼容 node 22/24）→ 校验 tag==package.json → `npm ci` → `npm publish`（prepublishOnly 自动 `npm run build`）。

### 发布约束（重要）

- **workflow 文件名与 npmjs.com 绑定强绑定**：包 Settings → Trusted publishing 绑定 `Anyuluo996/koishi-plugin-gscore-adapter-fork` + `publish.yml`（区分大小写）。改 workflow 文件名必须同步改 npmjs.com 绑定，否则 registry 报「OIDC token exchange error - package not found」。
- **禁止长期 npm token 发布**：npm 新政 2027-02-28 起 bypass-2FA token 直接发布关停；仓库无 `secrets.NPM_TOKEN`，不要加回。
- **`npm ci` 必须有 `package-lock.json`**：依赖变更后需重新生成。注意本仓库位于 yakumo 工作区内，**直接在仓库目录跑 `npm install --package-lock-only` 会被上层 workspaces 吞掉**（"up to date" 不写文件）——须把 package.json 拷到工作区外的中性目录生成，再拷回提交。

### 发布失败排障

- Publish 步骤加 `--loglevel verbose` 看 OIDC 交换日志（npm 源码 `lib/utils/oidc.js`）。
- `ENEEDAUTH` = OIDC 未触发/交换失败；`EOTP`/`E404` = 有 token 抢占（查 NODE_AUTH_TOKEN 残留）。
- **应急兜底**：本地 `npm stage publish --registry=https://registry.npmjs.org --proxy=null --https-proxy=null`（.npmrc 有失效代理，必须带 `--proxy=null --https-proxy=null`；staged 无需 2FA），随后在 npmjs.com Staged Packages 点 Approve（通行密钥）。

### 容器部署（与发版解耦）

内网容器部署走 tarball 替换：`npm pack` → 上传 → 解包替换容器内 `node_modules/<pkg>`（替换前备份）→ 重启容器。具体主机与容器名为内部运维约定，不入公网文档。

### 多实例约定（控制台内嵌页）

- 每实例页面 `id: gscore-<botId>`、`name: 早柚核心 (<botId>)`、`path: /gsuid-core/<botId>`；botId 未配兜底 `default`，schema 校验 `^[\w.-]+$`。
- 新版 GsCore 网页控制台路径固定 `app/`（httpPath 默认值已改）；连旧版核心才需 `genshinuid`，连 18765 端口的 core 须显式配 `port`。
