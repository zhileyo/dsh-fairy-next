# AGENTS.md

> 给在本仓库动手的 AI agent 与贡献者的操作手册。人类向的介绍、截图和配置说明在
> [README.md](README.md)；这一页只回答三件事：**怎么跑、改哪里、别碰什么**。

## 1. 项目是什么

`dsh-fairy-next` 是一组 **DSH（DeepSeek Harness）插件包**，把《绝区零》Fairy 的
「空洞深潜系统（H.D.D）」做成主题：整站换肤、吉祥物舞台、满宽输入坞、语音朗读、
余额卡、空白会话页启动行为。目标宿主版本 **DSH 0.2.2-rc.5**，套件版本 **0.1.5**，
上游移植自 [Chengzhibense/Fairy-DSH](https://github.com/Chengzhibense/Fairy-DSH)（按 0.1.1-rc.2 编写）。

仓库与锚包叫 `dsh-fairy-next`，六个子包是 `dsh-fairy-*`：`dsh-fairy` 与
`dsh-fairy-voice` 在 npm 上已被他人占用，所以语音包叫 `dsh-fairy-speech`。包名只是安装名，
宿主契约里的 `dsh-fairy` / `fairy-*` 标识符不跟着变（见 [硬约束](#5-硬约束)第 1 条）。

## 2. 环境

| 项 | 值 |
| --- | --- |
| Node | `>=22.12.0`（根 `engines`） |
| 包管理器 | `pnpm@11.28.5`（`packageManager` 锁定） |
| 链接方式 | `nodeLinker: hoisted`、`linkWorkspacePackages: true`、`preferWorkspacePackages: true` |
| 宿主 | `@deepseek-ai/dsh@0.2.2-rc.5`（根 devDependency） |
| 构建工具 | Rollup 4 + TypeScript 5.9（只在根 `devDependencies`，不进七个包） |
| 平台 | Windows / macOS 均可；脚本不写死本机路径（`tools/cdp/zzz-check.mjs` 的 Chrome 路径除外，见[已知陷阱](#8-已知陷阱)） |

## 3. 仓库结构

| 路径 | 内容 |
| --- | --- |
| `packages/dsh-fairy-next` | 锚包：`skin.json` + `cordis.patch.yml`，宿主半边只有空 `apply()` |
| `packages/dsh-fairy-visual` | 主题主体；客户端 `src/client/*.ts(x)`，宿主半边 `src/index.js` + `src/persona.js` + `src/store.js` |
| `packages/dsh-fairy-startup` | 空白会话页启动策略；只有客户端 `src/client/index.ts` |
| `packages/dsh-fairy-balance` | 余额卡；客户端 `src/client/index.tsx`，宿主半边手写在 `lib/` |
| `packages/dsh-fairy-speech` | 朗读与 TTS；客户端 `src/client/*.ts(x)`，宿主半边 `lib/index.js` + `lib/server/` |
| `packages/dsh-fairy-dock` | 浏览器 dock 与 stdio 代理；客户端 `src/client/index.tsx`，宿主 `src/index.js` + `proxy.cjs` + `deployment-config.cjs` |
| `packages/dsh-fairy-contracts` | 跨包只读契约（设置 namespace、DOM 标记、诊断、传输类型），纯 ESM，无 `./client` |
| `packages/*/test/` | 各包纯函数与契约单测（`node --test`） |
| `tools/` | 构建、校验、审计、打包、发布、开发实例脚本（见[常用命令](#4-常用命令)） |
| `tools/cdp/` | 真实 Chromium + CDP 探针（清单见 [docs/VERIFICATION.md](docs/VERIFICATION.md)） |
| `dev/profile/` | 隔离开发实例的 DSH profile，`dev-setup` 用 junction 挂进 `.dsh-dev-home/` |
| `docs/` | ADAPTATION / REFACTOR / VERIFICATION / TTS / TTS-CLOUD / DOCK / REPO |
| `docs/refactor/baseline/` | 迁移前冻结产物与 SHA-256 清单，构建时内联并校验（见硬约束 7） |
| `audit/` | 审计产物的落脚点：`literal-exceptions.json` 是静态文案比对的例外清单，日志与报告由脚本生成 |
| `.github/workflows/` | 只有一个 `publish-npm.yml`（打 tag 或手动触发） |
| `.cnb.yml` | CNB 侧拉取式镜像流水线本体（见硬约束 2） |

**源码与产物的边界**：五个前端包的 `lib/client.js` 全部由 `tools/build-client.mjs` 生成；
visual 与 dock 的宿主半边由 `src/*.js` 原样复制进 `lib/`；balance、speech、startup 的宿主半边
**直接维护在 `lib/`**（没有 `src/index.js`）。锚包与 contracts 不参与客户端打包。

## 4. 常用命令

### 4.1 构建与校验

| 命令 | 作用 |
| --- | --- |
| `pnpm install` | 装根工具链与七个 workspace 包 |
| `pnpm build` / `node tools/build-all.mjs` | 重建五包 `lib/client.js`，并把 visual/dock 的宿主半边复制进 `lib/`；按冻结基线内联灰度回退工厂 |
| `node tools/build-client.mjs packages/<pkg>` | 只重建一个包 |
| `pnpm typecheck` | 存量兼容类型 + 新契约严格类型（`tsconfig.json` + `tsconfig.contracts.json`） |
| `pnpm test` | 各包 `test/*.test.js` |
| `pnpm verify` / `node tools/verify-build.mjs` | 校验客户端 bundle 的四条不变量（见下） |
| `pnpm refactor:check` / `node tools/verify-refactor.mjs [--browser]` | 类型、构建、单测、静态文案、离线打包；`--browser` 追加真实 Chromium 新旧对照，日志落 `docs/refactor/logs/` |
| `pnpm refactor:browser` | 单独跑重构阶段的浏览器对照 |
| `pnpm audit:check` / `node tools/verify-audit.mjs` | 在 `verify-refactor` 之上再跑官方鉴权、浏览器审计与报告检查，日志落 `audit/logs/` |
| `node tools/check-client-literals.mjs` | 现代实现与基线冻结产物的文案逐条比对，结果写入 `docs/refactor/literals.json` |
| `node tools/patch-reasoning-effort.mjs [--check]` | 让第三方推理强度插件落到 fallback 分支（幂等，重装插件后要重跑） |

`verify-build.mjs` 检查的四条（只查有 `dsh.client` 的包）：

1. `lib/client.js` 存在；
2. 以 `window.__ModuleLoader__.load({` 开头，以 `});` 结尾；
3. bundle 里的 `id:` **等于包名**；
4. 同步 `require()` 只允许平台模块表 + `package.json` 的 `dsh.client.external` +
   `react/jsx-dev-runtime`；**相对路径 `require()` 直接失败**。

### 4.2 打包与发布

| 命令 | 作用 |
| --- | --- |
| `pnpm run pack:all` / `node tools/pack-all.mjs [--install-test]` | 按依赖顺序把七个包打成 tarball 到 `.dsh-market-home/pkgs`，写 `pack-manifest.json`，校验 `files`/`main`/`exports` 与内部版本范围；对声明了 `bundleDependencies` 的锚包，先把子包按**已打好 tarball 的文件清单**复制进它的 `node_modules` 再 pack（打完删除），并核对每个子包真在 tarball 里；`--install-test` 再以 `--offline` 装进临时目录核一遍，从锚包按名字解析内联子包，并断言顶层只有这七个包。注意 `pnpm pack` 是 pnpm 自带命令，不是这个脚本 |
| `node tools/publish-npm.mjs [--dry-run]` | 按 `pack-manifest.json` 逐条 `npm publish <tgz>`，跳过 registry 上已有的版本；发布只走它，不要按目录 publish |
| `node tools/trust-publisher.mjs [--check]` | 批量登记 Trusted Publisher（OIDC）。账号开了 2FA，要按提示点一条 `https://www.npmjs.com/auth/cli/<authId>` 授权链接（约 5 分钟失效） |
| `node tools/bump-version.mjs <x.y.z>` | 七包同一版本号：改七份 manifest 与锚包的 `^` 范围，之后 `pnpm install --lockfile-only` |
| `node tools/prepare-publish.mjs` | 生成待发布包元数据（homepage/repository/bugs/author 都由 `REPO_URL` 派生） |
| `node tools/pin-versions.mjs` | 把包间 `link:` 依赖改写成版本范围（发布前） |
| `node tools/npm-cli.mjs` | npm 调用封装（库，不是 CLI）：统一 Windows `.cmd` 与参数转义，`pack-all` / `publish-npm` 共用 |

### 4.3 开发实例与验收

| 命令 | 作用 |
| --- | --- |
| `node tools/dev-setup.mjs` | 准备隔离实例：`.dsh-dev-home/` + `profiles/fairy-dev` junction → `dev/profile` |
| `pwsh -File tools/dev-start.ps1 -Port 3400` | 起隔离实例并打印带 token 的 URL；`-WithChrome` 同时起 CDP 9222，`-WithBalance` 允许余额卡读真实凭据 |
| `node tools/mock-tts.mjs --port=9881` | GPT-SoVITS 兼容假 TTS，用来验完整语音链 |
| `node tools/gpt-sovits-check.mjs` | 在当前 `DSH_HOME` 真实安装并启动 GPT-SoVITS（需联网与数 GB 空间） |
| `node tools/cdp/<name>.mjs <url>` | 真实 Chromium + CDP 数值断言（清单见 [docs/VERIFICATION.md](docs/VERIFICATION.md)） |

### 4.4 一次性脚本

`node tools/gen-theme-ramp.mjs`（生成 HDD 中性色阶）、`node tools/port-packages.mjs`（迁移期
搬运旧前端）、`node tools/audit-host-auth.mjs`、`node tools/audit-browser.mjs`、
`node tools/finalize-audit.mjs`、`node tools/audit-report-check.mjs`、`node tools/record-fix.mjs`
（审计链路的内部步骤，由 `verify-audit` 串联）平时不用单独跑。
`node tools/client-source.mjs` 供测试读取 bundle 中的现代实现片段，不是可执行入口。

## 5. 硬约束

1. **运行时标识符是兼容面，不要顺手改名。** 包名与仓库名变过几轮，但下面这些属于宿主契约
   或用户已有数据的落盘位置，改动即破坏兼容：
   - 宿主路由 `/dsh-fairy/settings`、`/dsh-fairy/persona*`、`/fairy-voice/*`、`/browser-dock/*`
   - `ROUTE_PREFIX = '/dsh-fairy'`（`packages/dsh-fairy-visual/src/index.js`）
   - 设置 namespace `fairy-visual` / `fairy-identity` / `fairy-persona`，`localStorage` 键
     `dsh-fairy:debug`、`dsh.fairyVoice.volume`、`dsh.fairy.frontend`
   - CSS 前缀 `.dsh-fairy-*`、`.dsh-hdd-*`，DOM 标记 `data-dsh-fairy-*`
   - `$DSH_HOME/fairy-visual/`（`settings.json` / `identity.json` / `persona.json`）、
     `$DSH_HOME/fairy-voice/`、`$DSH_HOME/browser-dock/`
2. **`.cnb.yml` 是 CNB 侧拉取镜像本体。** 只允许 `tencentcom/git-sync` +
   `sync_mode: pull` + `crontab`/`web_trigger`；不要加 push 触发，也不要建从 CNB 反向推
   GitHub 的流水线——那会和拉取形成回环。改动后要重新解析定时任务（只有 `.cnb.yml`
   变更的那次 push 才会刷新）。
3. **只往 GitHub `origin` 推。** CNB 是只读镜像；`git push cnb` 只用于新仓库首次 bootstrap。
4. **七个包同一个版本号、一起发布，但用户只装一个。** 锚包用 `bundleDependencies` 把六个子包
   内联进自己的 tarball（宿主 `dsh-app-boot` 的 `dependencyClosure()` 会从 bundle 目录解析依赖
   闭包，所以花名册按包名仍能找到内联副本），六份子包 tarball 仍然各自发布。这条内联是
   `pack-all` 做的：它把子包按**已打好 tarball 的文件清单**复制进锚包的 `node_modules` 再 pack，
   打完删掉——手写 `npm publish packages/dsh-fairy-next` 会发出一个没有内联子包的空壳，别那么干。
   **整套不允许有第三方运行时依赖**：七个包的 `dependencies` 只能指向套件内的包（宿主提供的
   `@deepseek-ai/cordis` 走 `peerDependencies`，不算）。理由同上——内联进来的子包没人替它解析
   第三方依赖，一加就等于「装一个包」失效。需要某个库时先看能不能自己写（朗读用的 markdown
   提炼器就是这么收回来的，见 `packages/dsh-fairy-speech/lib/server/markdown-speech.js`），
   守住 `packages/dsh-fairy-next/test/bundle.test.js` 与 `pack-all --install-test` 的两条断言。
   改版本只走 `node tools/bump-version.mjs <x.y.z>`，随后 `pnpm install --lockfile-only` 并一起
   提交，否则锚包的依赖范围与发出的版本脱节、装上后会解析到旧包。
5. **发布只走 OIDC + `pack-all` 的 tarball。** 工作流是
   `.github/workflows/publish-npm.yml`（打 `v*` tag 或手动触发，默认 dry-run），发的是
   `pack-all` 打出来的 tarball，不要改回按目录 publish。打 tag 的那次发布结束后会自动建
   GitHub Release（只挂锚包那一个 tarball，已存在则跳过），所以 `permissions` 里要有
   `contents: write`——别为了「最小权限」把它删回 `read`，否则发布成功、Release 步骤 403。
   工作流保持 `id-token: write`、不要加回 `NODE_AUTH_TOKEN`（它会让 npm 放弃 OIDC）、也不要给
   `setup-node` 设 `registry-url`。npm 版本必须 ≥ 11.5.1（Node 24 自带 npm 11；Node 22 的
   npm 10 换不到 OIDC 令牌）。Trusted Publisher 关系用 `node tools/trust-publisher.mjs` 配
   （npm ≥ 11.15 的 `npm trust`，`--check` 只读）；七个关系现在都已生效。
   **历史包袱**：关系只能挂在已存在的包上，所以 `0.1.0` 首版是用仓库 Secret `NPM_TOKEN` +
   输入 `bootstrap_token=true` 发的；这两样连同工作流里的认证步骤都已删除，别再走回头路。
   工作流现在有一条断言：`.npmrc` 里一旦出现 `_authToken` 就失败，防止 OIDC 被静默绕过。
6. **五包 `lib/client.js` 现在全部是生成产物。** visual、dock、balance、startup、speech 统一维护
   `src/client/*.ts(x)`，修改后运行 `tools/build-all.mjs`，不要直接改 `lib`。visual 与 dock 的
   `lib/index.js`（及 `lib/persona.js`、`lib/store.js`）也由 `src/*.js` 覆盖，同样不要手改；
   balance / speech / startup 的宿主半边只存在于 `lib/`，那部分才是手改对象。
7. **`docs/refactor/baseline/` 是迁移前冻结产物。** 只用于一致性比较与灰度回退，禁止覆盖，也
   不要用 `port-packages.mjs` 重新迁入旧前端。完整实施、三角色范围与待验收项见
   [docs/REFACTOR.md](docs/REFACTOR.md)。

## 6. 代码约定

- ESM（`"type": "module"`），除非必要不新增依赖；客户端 bundle 不能碰 node 内置模块。
- 客户端新增能力写 `src/client/*.ts(x)`，服务端保持 ESM；构建只做类型擦除 + Rollup，不用
  需要额外运行时的语法。
- 主题侧的样式改动要同时满足：中英两套文案锚点、`prefers-reduced-motion: reduce`
  下过渡帧为 0、文字对比度 **≥ 4.5:1**。
- 文档与注释用中文；注释写「为什么」，不写「做了什么」。
- 提交信息用中文 type + 全角冒号：`新增特性：` / `代码重构：` / `问题修复：` / `编译代码：` /
  `CI/CD：` / `文档修改：` / `样式修改：` / `其他提交：`，正文固定「1.原因分析」与
  「2.修改方法」两项；改坏对外契约的提交在原因分析里写明不兼容与受影响方。

## 7. 文档地图

| 文件 | 内容 |
| --- | --- |
| [README.md](README.md) | 特性、安装、配置面、开发、验收、打包、镜像拓扑 |
| [docs/ADAPTATION.md](docs/ADAPTATION.md) | 目标宿主版本与 0.1.1 → 0.2.x 的不兼容点 |
| [docs/VERIFICATION.md](docs/VERIFICATION.md) | `tools/cdp/` 工具清单、一致性现状、已验证行为、差异归因 |
| [docs/REFACTOR.md](docs/REFACTOR.md) | React/TypeScript 迁移、Cordis/DI/生命周期、灰度回退与验收门槛 |
| [docs/TTS.md](docs/TTS.md) | GPT-SoVITS 部署、复刻、接入与采样率配置 |
| [docs/TTS-CLOUD.md](docs/TTS-CLOUD.md) | 云端 TTS 协议、复刻流程与验证范围 |
| [docs/DOCK.md](docs/DOCK.md) | 浏览器 dock 的代理、会话归属、接管与路由鉴权 |
| [docs/REPO.md](docs/REPO.md) | 仓库迁移/建镜像的逐步操作清单 + `cnb` CLI 用法 |
| [NOTICE](NOTICE) / [LICENSE](LICENSE) | 上游出处、改动说明、第三方许可、商标边界（NOTICE 是唯一的归属文件，不要拆） |

## 8. 已知陷阱

- `dsh web` 子命令自带 profile 语义，直接 `dsh web` 会以 `web` profile 启动；
  `--profile` 与 `DSH_PROFILE` **不能同时给**。
- 隔离实例的 `DSH_HOME` 是 `.dsh-dev-home`（已 gitignore）。**未登录时 `Ctrl+Alt+,` 打开的是
  「开始使用」引导页而不是设置面板**，要验收设置页得先把 `~/.dsh/.credentials.yaml` 复制进去。
- `lib/client.js` 里同时存在新旧两套工厂：执行前按 `localStorage['dsh.fairy.frontend']` 二选一，
  页面内不做热切换。改动后若看到旧行为，先确认这个开关（和基线哈希校验）而不是怀疑构建。
- `tools/cdp/` 的浏览器路径默认取 macOS 的 Google Chrome，其它平台设 `CHROME_PATH`；
  `zzz-check.mjs` 仍写死 macOS 路径，跨平台跑之前先改那一行。
- pnpm 在无 TTY 环境下会打 `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`，属正常，不影响
  `build` / `verify`。
- `tools/dev-start.ps1` 的 node 依次取 `DSH_NODE`、PATH 上的 `node`；只有 Chrome 目录还带
  `ms-playwright/chromium-*` 版本号，升级 Playwright 后要改那一行。
- 非交互 shell 下 git 的 credential helper（`git-credential-manager.exe`）可能失败
  （`couldn't create signal pipe`、`failed to execute prompt script`）；可改用
  `git -c http.sslBackend=openssl -c "http.https://github.com/.extraheader=Authorization: basic <base64(x-access-token:TOKEN)>"`。
  `gh` CLI 可用，`Invoke-WebRequest` 走 HTTPS 可能 SSL 失败，别用它探测 GitHub/CNB。
- **npm 对新包名有创建速率限制**：一次发多个「从没在 registry 上出现过」的名字，很快就会
  `E429` + `Could not publish, as user undefined: rate limited exceeded`。这不是凭据、manifest
  或限流窗口的问题——连 `--otp` 换成 token 也一样，registry 也不给 `retry-after`。
  同类账号的实测（[npm/cli#8507](https://github.com/npm/cli/issues/8507)）是「发到第 25 个
  之后当天就不让再建新包，第二天才恢复」。已上架的包正常发新版本不受影响；已发出去的版本
  重跑会被 skip，所以重试是安全的，只是要等。
- **OIDC 发布偶尔会变成 staged 发布**：`0.1.3` 那次 `dsh-fairy-speech` 在 CI 里打印了
  `+ dsh-fairy-speech@0.1.3`，registry 上却查不到版本，重跑报
  `E409 … Cannot publish over previously staged version "0.1.3"`，几分钟后它自己在 registry 上
  转正（`latest` 也跟上）。所以看到「CI 说发了、registry 查不到」先别升版本号：用
  `npm stage list <pkg>` 看有没有待审批记录，有就 `npm stage approve <stage-id>`
  （要 2FA）或到包页面审批；packument 的 CDN 缓存还会再骗你几分钟，务必用干净的
  `--cache` + `--prefer-online` 复测，别用带 `?t=` 的 URL 猜。
- `.dsh-dev-home/`、`.dsh-market-home/`、`.pnpm-store/`、`.agents/` 都是本地产物，不要提交；
  `audit/logs/`、`docs/refactor/logs/` 下的 `*.log` 由 `.gitignore` 的 `*.log` 规则忽略。
