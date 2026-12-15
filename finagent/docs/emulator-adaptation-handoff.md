# FinAgent Firebase Emulator 适配交接文档（Handoff & Audit Guide）

> **目的**：记录 `finagent` 为适配 `app-deploy` Firebase Emulator 容器而进行的规则性结构与引导代码重构，供后续 Agent 理解改动原因、定位关键文件，并在后续开发与代码审核中守住生产安全性（Prod-Safety）与模拟器可用性底线。
>
> **规范依据**：[agent-firebase-emulator-adaptation.md](https://github.com/lzagt/wf/blob/main/container/manuals/agent-firebase-emulator-adaptation.md)

---

## 1. 变更背景与目标

此前 `finagent` 在 `app-deploy` 容器中无法正常运行的根本原因有两点：

1. **目录结构与容器自动发现约定不匹配**：
   - 原项目将 `firebase.json`、`firestore.rules`、`firestore.indexes.json` 与 `functions/` 嵌套在 `finagent/firebase/` 下。
   - `app-deploy`（以及 `sbx-ctl deploy start --dir finagent/dist`）默认在项目根目录查找 `firebase.json`、`firestore.*` 和 `./functions/package.json`。嵌套布局导致 Functions 模拟器未被启用、Hosting `/fa/** -> finagentApi` 重写丢失（前端 `/fa/api/**` 请求回退到 `/index.html` 返回非 JSON）、以及容器未能加载项目真实 `firestore.rules`。
2. **硬编码端口与非 prod-safe 的客户端模拟器开关**：
   - 服务端 `functions/src/index.ts` 在 `FUNCTIONS_EMULATOR === 'true'` 时硬编码了 `FIRESTORE_EMULATOR_HOST = '127.0.0.1:5713'`（仅适用于本地 `firebase.json` 自定义端口，与 `app-deploy` 的 `8080` 端口冲突，且违反手册第 5 条黄金法则）。
   - 客户端原 `src/lib/emulatorConfig.ts` 默认使用 `VITE_USE_EMULATORS ?? "auto"`（在 localhost 上自动连模拟器，违反“生产构建默认绝不启用模拟器”的第 2 条黄金法则），`flag === "true"` 分支缺少 `window.location.hostname` 本地护栏，且通过 `const env = import.meta.env` 别名阻碍了 Vite 对生产包中模拟器代码与端点的静态死代码消除（DCE）。

本次重构的核心目标：**让 `npm run build:emulator` + `npm run build:func` 产出的构建可直接被 `app-deploy` 自动识别并正确运行，同时保证 plain `npm run build` 产出的生产包零模拟器代码泄漏、零默认模拟器开关。**

---

## 2. 变更清单（Before / After 与规则映射）

| 涉及文件 / 目录 | 变更前（Before） | 变更后（After） | 对应规范章节 |
| :--- | :--- | :--- | :--- |
| `firebase.json`, `firestore.rules`, `firestore.indexes.json`, `functions/` | 位于 `finagent/firebase/` 子目录，`firebase.json` 中 `hosting.public` 为 `"../dist"` | 扁平化迁移至 `finagent/` 根目录，`hosting.public` 设为 `"dist"`，删除空 `firebase/` 目录 | §2.1, §2.2, §5.3（Rule 4） |
| `package.json` | 仅提供 `build:emul`，脚本指向 `firebase/functions` 与 `--config firebase/firebase.json` | 新增标准脚本 `build:emulator`（保留 `build:emul` 别名），`build:func` / `test:func` / `emulator` / `deploy` 指向根目录 `functions` 与 `firebase.json` | §3.1, §5.4 |
| `vite.config.ts`, `tsconfig.json`, `src/lib/api.ts` | `@core` 别名及 `include`/`exclude` 指向 `./firebase/functions/src/core` | 更新路径为 `./functions/src/core`（`api.ts` 注释同步更新） | 结构扁平化同步 |
| `functions/src/index.ts` | 存在 `if (isEmulator && !process.env.FIRESTORE_EMULATOR_HOST) process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:5713'` | 删除硬编码端口逻辑；仅保留 `initializeApp()` 与 Emulator Suite 自动注入的环境变量；`isEmulator` 仅用于门控 `MARKET_DATA_MOCK` | §1 Rule 5, §4.2 |
| `src/lib/emulatorConfig.ts` | 存在 `"auto"` 默认值、`const env = import.meta.env` 别名、无 hostname 护栏 | **已删除**，逻辑合并进 `src/lib/firebase.ts` | §1 Rule 2, §3.2 |
| `src/lib/firebase.ts` | 依赖 `emulatorConfig`，无 `emulatorsConnected` 单例防重连保护，模拟器模式下也强制要求 `VITE_FIREBASE_APP_ID` | 采用手册 §3.2 单例模式：直接读取 `import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true'` 结合 `isLocalHost` 双重护栏；仅在非模拟器模式强制校验 `appId`；使用 `getApps().length ? getApp() : initializeApp(...)` 与 `emulatorsConnected` 幂等连接 Auth/Firestore Emulator（不引入 `firebase/functions`，因前端走相对路径 `/fa/api/**`） | §1 Rule 1–2, §3.2, §4.1, §4.3, §4.4 |
| `env/.env.emulator`, `env/.env.development`, `env/.env.example` | 使用 `VITE_USE_EMULATORS`、`VITE_AUTH_EMULATOR_HOST/PORT`、`VITE_FIRESTORE_EMULATOR_HOST/PORT` | 统一为手册变量名：`VITE_USE_FIREBASE_EMULATOR`、`VITE_FIREBASE_AUTH_EMULATOR_URL`、`VITE_FIREBASE_FIRESTORE_HOST`、`VITE_FIREBASE_FIRESTORE_PORT`；`env/.env.emulator` 对应 `app-deploy`（`demo-project`、`9099`/`8080`），`env/.env.development` 对应本地 `npm run emulator`（`demo-finagent`、`5715`/`5713`） | §3.1 |
| `/workspace/webapps/.node_mnt` | 仅包含 `aacal/node_modules` | 补充 `finagent/node_modules` 与 `finagent/functions/node_modules` | §5.2 |
| `.gitignore` | 引用 `firebase/.firebase/`、`firebase/.firebaserc`、`firebase/functions/lib`，缺少 `.emulator-data/` | 更新为 `.firebase/`、`.firebaserc`、`functions/lib`，补充 `.emulator-data/`、`functions/.env.local`、`functions/.secret.local` | §5.1 |
| `README.md` | 文档中仍引用 `firebase/` 路径与 `build:emul` | 同步所有根目录路径、`build:emulator`、以及 `app-deploy` 预构建说明 | 文档一致性 |

---

## 3. 后续维护与代码审查红线（Audit Invariants）

后续 Agent 在修改或审核 `finagent` 时，必须遵守以下不可违背的不变量：

1. **禁止使用 `import.meta.env.DEV` 或 `NODE_ENV === 'development'` 门控模拟器**：
   - `app-deploy` 容器运行的是 `vite build --mode emulator` 生成的静态生产构建产物（其中 `DEV === false`、`NODE_ENV === 'production'`）。
2. **禁止在 `src/lib/firebase.ts` 中恢复 `"auto"` 默认值或别名化 `import.meta.env`**：
   - 必须保留 `import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true'` 的直接属性访问，以便 Vite 在 `npm run build`（生产构建）时将该条件静态折叠为 `false` 并彻底剔除 `connectAuthEmulator` / `connectFirestoreEmulator` / `localhost` / `demo-project` 等符号与字面量。
   - 必须保留 `isLocalHost`（`localhost` / `127.0.0.1`）运行时护栏作为纵深防御。
   - 绝不能在 `env/.env` 或 `env/.env.production` 中开启 `VITE_USE_FIREBASE_EMULATOR=true`。
3. **禁止在 `functions/src/` 或共享 `@core/` 代码中硬编码端口、Host 或 `"demo-project"`**：
   - `functions/src/index.ts` 保持无参 `initializeApp()`，由 Firebase Emulator Suite 自动注入 `FIRESTORE_EMULATOR_HOST`、`FIREBASE_AUTH_EMULATOR_HOST` 与 `FUNCTIONS_EMULATOR`。
   - 若未来需要新增仅限模拟器的行为（如 `MARKET_DATA_MOCK`），必须严格门控在 `process.env.FUNCTIONS_EMULATOR === 'true'` 之下。
4. **保持根目录配置与真实安全规则**：
   - `firebase.json`、`firestore.rules`、`firestore.indexes.json`、`functions/` 必须保留在 `finagent/` 根目录。
   - 禁止为了迁就容器而在 `firebase.json` 中写入 `"public": "public"`、`"host": "0.0.0.0"` 或 `emulators.eventarc` 等容器覆盖项（`prepare-config.js` 会在容器启动时动态生成并合并）。
   - 禁止放宽 `firestore.rules` 为 `allow read, write: if true`；客户端写操作仍必须全部经由 `finagentApi`（`functions/src/app.ts`）通过 Admin SDK 事务完成。
5. **注意 `functions/lib/` 预编译与 `DEPLOY_FUNCTIONS_BUILD=auto` 行为**：
   - 只要磁盘上已存在 `functions/lib/index.js`，`app-deploy` 的 `entrypoint.sh`（默认 `DEPLOY_FUNCTIONS_BUILD=auto`）不会自动重新运行 `tsc`。因此**每次修改 `functions/src/` 后、启动 `app-deploy` 前，必须执行 `npm run build:func`**。
6. **容器内离线行情模式与依赖隔离**：
   - 无外网或 Yahoo/Coinbase/ECB 不可达时，在 git-ignored 的 `functions/.env.local` 中设置 `MARKET_DATA_MOCK=true`（`entrypoint.sh` 会通过 `tar` 将隐藏的 `.env.local` / `.secret.local` 复制到 `/opt/deploy/functions`）。严禁提交 `.env.local` 或 `.secret.local`。
   - 若未来新增子包/函数目录，须同步更新仓库根 `/workspace/webapps/.node_mnt` 与 `finagent/.gitignore`。

---

## 4. 环境与构建矩阵

| 命令 | Vite Mode | 加载的 Env 文件 | 目标环境 |
| :--- | :--- | :--- | :--- |
| `npm run dev` | `development` | `env/.env.development` | 本地 CLI 模拟器（`npm run emulator`，项目 `demo-finagent`，端口 `5712`/`5713`/`5715`） |
| `npm run build:emulator` | `emulator` | `env/.env.emulator` | `app-deploy` 容器（项目 `demo-project`，Hosting `:5050` 代理 `/fa/**` 到 Functions `:5001`，Auth `:9099`，Firestore `:8080`） |
| `npm run build` | `production` | `env/.env.production.local`（需自行配置） | 真实生产 Firebase（静态剔除所有模拟器逻辑） |
| `npm run build:func` | — | — | 编译 `functions/src/` 到 `functions/lib/` |
| `npm run test:func` | — | — | 编译并运行 `functions` 单元测试（`node --test`） |

> 注：前端通过相对路径 `/fa/api/**` 调用 `finagentApi`（见 `src/lib/api.ts` 与 `firebase.json` 中的 `hosting.rewrites`），未使用 `httpsCallable`，因此客户端无需调用 `connectFunctionsEmulator`。

---

## 5. 验收与回归检查命令

在 `finagent/` 目录下执行以下检查以验证任意后续改动未破坏合规性：

```bash
# 1. Functions 编译与单元测试（确认 functions/lib 为最新且无硬编码端口）
npm run test:func
grep -rn "5713" functions/src functions/lib || true

# 2. 生产构建与泄漏检查（需提供 env/.env.production.local 或临时 VITE_FIREBASE_* 变量）
npm run build
grep -rnE "localhost:(8080|5001|9099)|127\.0\.0\.1:(8080|5001|9099)|demo-project|demo-api-key|connectFirestoreEmulator|connectAuthEmulator" dist/ || true

# 3. 模拟器容器构建（用于 app-deploy 启动）
npm run build:emulator
test -f dist/index.html
```
