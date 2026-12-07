# dsh-fairy-next

> 把《绝区零》里 Fairy 的「空洞深潜系统（H.D.D）」做成 DeepSeek Harness（DSH）的插件套件：整站换肤、常驻吉祥物舞台、满宽 HUD 输入坞、语音朗读、余额/电量卡，以及每个新文档都落在空白会话页。

[![license](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![npm](https://img.shields.io/badge/npm-dsh--fairy--next-cb3837.svg)](https://www.npmjs.com/package/dsh-fairy-next)
[![dsh](https://img.shields.io/badge/DSH-0.2.2--rc.5-62d4ff.svg)](https://github.com/deepseek-ai/dsh)
[![node](https://img.shields.io/badge/node-%E2%89%A522.12-339933.svg)](package.json)
[![mirror](https://img.shields.io/badge/mirror-cnb.cool-1f6feb.svg)](https://cnb.cool/zhileyo/dsh-fairy-next)

![Fairy 主题界面](docs/assets/fairy-overview.webp)

本项目是 [Chengzhibense/Fairy-DSH](https://github.com/Chengzhibense/Fairy-DSH) 在 **DSH 0.2.2-rc.5**
上的移植与适配（上游按 0.1.1-rc.2 编写），套件版本 **0.1.5**。上游许可、逐项改动、第三方
许可与商标边界都收在 [NOTICE](NOTICE) 里，许可证全文见 [LICENSE](LICENSE)。

## 1. 目录

- [文档地图](#2-文档地图)
- [特性](#3-特性)
- [安装](#4-安装)
- [包与目录](#5-包与目录)
- [配置](#6-配置)
- [开发](#7-开发)
- [验收](#8-验收)
- [打包与发布](#9-打包与发布)
- [仓库与镜像](#10-仓库与镜像)
- [待办](#11-待办)
- [贡献](#12-贡献)
- [许可](#13-许可)

## 2. 文档地图

| 文档 | 读者 | 内容 |
| --- | --- | --- |
| [README.md](README.md) | 使用者 | 特性、安装、配置面、开发、验收、打包与镜像拓扑 |
| [AGENTS.md](AGENTS.md) | AI agent / 贡献者 | 怎么跑、改哪里、别碰什么：命令表、硬约束、已知陷阱 |
| [docs/ADAPTATION.md](docs/ADAPTATION.md) | 适配者 | 目标宿主版本、0.1.1 → 0.2.x 的不兼容点与改法 |
| [docs/REFACTOR.md](docs/REFACTOR.md) | 维护者 | React/TypeScript 迁移、Cordis 生命周期、灰度回退与验收门槛 |
| [docs/VERIFICATION.md](docs/VERIFICATION.md) | 验收者 | `tools/cdp/` 工具清单、一致性现状、已验证行为与差异归因 |
| [docs/TTS.md](docs/TTS.md) | 部署者 | 本地 GPT-SoVITS 部署、复刻、采样率与音频格式 |
| [docs/TTS-CLOUD.md](docs/TTS-CLOUD.md) | 部署者 | 云端 TTS 协议、复刻流程与验证范围 |
| [docs/DOCK.md](docs/DOCK.md) | 开发者 / 运维 | 浏览器 dock 的代理、会话归属、接管与路由鉴权 |
| [docs/REPO.md](docs/REPO.md) | 维护者 | 仓库迁移、CNB 镜像的逐步操作与 `cnb` CLI 用法 |
| [NOTICE](NOTICE) / [LICENSE](LICENSE) | 所有人 | 上游出处、改动清单、第三方许可与商标边界 |

## 3. 特性

| 能力 | 说明 |
| --- | --- |
| 主题 | HDD 深空网格背景、Fairy 舞台与状态机、侧栏聚合物板、满宽 composer dock、Hero 投影、模式切换 glitch、独立设置页 |
| 吉祥物 | 眼睛大小 / 动画速度可调；低功耗模式停装饰动画并按 15 fps 采样（保留原运动周期）；日间模式用浅色主题；弹窗打开时暂停主视觉 |
| 会话浮球 | 在「Fairy 控制台 → 通用配置 → 会话浮球」开启（默认开启）：新对话保持原舞台，首次发送后变为浮球；支持左键拖动、边缘吸附、位置记忆、右键恢复与方向键微调，窗口缩放时自动避让输入坞与控制区 |
| 输入坞 | 命令、模式、推理强度三枚控件与官方布局对齐，不新增固定占位 |
| 推理强度座 | 第三方插件 `@ayanehana/dsh-reasoning-effort` 的座位；默认圆钮，可切换「大肥鱼」贴图（见 [开发](#7-开发)） |
| 语音 | 朗读控制胶囊（自动朗读 + 音量热区）、波形、参考音频上传；支持 GPT-SoVITS 本地服务（含一键部署）与 OpenAI 兼容云端 TTS，硅基流动可提交原始音频创建复刻音色；不可用时静默降级 |
| 余额 / 电量 | 侧栏底部余额卡 + 今日 token 估算；HDD 模式下文案变「今日电量」；有 API Key 时标「API 余额」，否则读登录账户钱包标「账户余额」 |
| 启动行为 | 每个新 document 落到空白会话页，不再恢复上次会话 |
| 人设 | 自定义人设正文 + 身份条款 + 4 份允许在线使用的参考语料，按需添加；语料以可移除标签管理，完整素材库仍随包保留 |
| 插件更新 | 通用配置里的「插件更新」通过宿主插件管理器检查兼容稳定版本，并更新锚包与六个内联子包 |
| 浏览器 dock | 配合 `@playwright/mcp` 的 stdio 代理，给自动化留一个可见浏览器；与主题相互独立 |

## 4. 安装

需要 **Node ≥ 22.12**、**pnpm 11**（`packageManager` 已锁 `pnpm@11.28.5`）。

装进一个已有 DSH 有两种方式（插件市场，或用 `node tools/pack-all.mjs` 打出的 tarball），产物怎么来见
[打包与发布](#9-打包与发布)。**npm 上只需要一个包名**：`dsh-fairy-next` 的 tarball 里内联了六个子包
（见 [包与目录](#5-包与目录)），装它一个就把整套插件装齐。想在不碰 `~/.dsh` 的隔离实例里试主题，
见 [开发](#7-开发)。

进入 DSH 后按 <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>,</kbd> 打开设置，配置都收在「Fairy 控制台」一页
（见 [配置](#6-配置)）。**未登录时打开的是「开始使用」引导页而不是设置面板。**

## 5. 包与目录

市场只需要安装 `packages/dsh-fairy-next`（锚包）：它的 `skin.json` 让宿主把它识别成主题，
`cordis.patch.yml` 一次插入下面五条插件行，市场据此一键停/起整组。

锚包的 tarball **自带这六个子包**（`bundleDependencies`）：装 `dsh-fairy-next` 之后，六个包躺在
`node_modules/dsh-fairy-next/node_modules/` 里，不会再被单独解析一次。宿主是按 bundle 的依赖闭包
解析包名的（`dsh-app-boot` 的 `dependencyClosure()`），所以花名册里那五行照旧按 `dsh-fairy-visual`
这类名字命中内联副本 —— 一份 tarball、七个插件，两件事并不冲突。子包同时仍各自发布到 npm，
想只装某一个（比如不要 dock）时的老办法照旧可用。

| 包 | 职责 | 源码 → 产物 |
| --- | --- | --- |
| `dsh-fairy-next` | 锚包：安装入口，`skin.json` + 内联的六个子包；宿主半边只有空 `apply()` | — |
| `dsh-fairy-visual` | 主题主体（背景、舞台、输入坞、设置页）与设置落盘 | `src/client/*.ts(x)` → `lib/client.js`；`src/*.js` → `lib/` |
| `dsh-fairy-startup` | 新 document 落到空白会话页 | `src/client/index.ts` → `lib/client.js` |
| `dsh-fairy-balance` | 余额卡与今日 token 估算 | `src/client/index.tsx` → `lib/client.js`；宿主半边手写于 `lib/` |
| `dsh-fairy-speech` | 朗读控制、波形、TTS 配置页（宿主半边 + 客户端半边） | `src/client/*.ts(x)` → `lib/client.js`；宿主半边 `lib/index.js` + `lib/server/` |
| `dsh-fairy-dock` | 浏览器 dock 与 `@playwright/mcp` 的 stdio 代理（`proxy.cjs`） | `src/client/index.tsx` → `lib/client.js`；`src/index.js` → `lib/index.js` |
| `dsh-fairy-contracts` | 跨包只读契约（命名空间、DOM 锚点、诊断、传输类型） | 纯 ESM，不打包 |

包名不统一是有意的：仓库与锚包都叫 `dsh-fairy-next`（市场按这个名字装），六个子包是
`dsh-fairy-*`（`dsh-fairy` 与 `dsh-fairy-voice` 在 npm 上已被别人占，语音包因此叫
`dsh-fairy-speech`）。改名只影响安装名，宿主侧的路由、`localStorage` 键、`$DSH_HOME` 目录和
CSS 前缀仍沿用 `dsh-fairy` / `fairy-*`，见 [AGENTS.md](AGENTS.md) 的硬约束。

七个包**同一个版本号、一起发布**：锚包声明的是 `^0.1.5` 这类范围，所以版本只能整批动
（`node tools/bump-version.mjs <version>` 会改七份 manifest 和锚包的依赖范围，并提示
regenerate lockfile）。五包前端统一维护 React + TypeScript 源码，`lib/client.js` 全部由构建生成；
迁移阶段内联旧工厂，支持按包灰度与刷新回退。实施步骤、架构接入及真实宿主验收门槛见
[前端重构实施文档](docs/REFACTOR.md)，源码约定见 [AGENTS.md](AGENTS.md)。

```text
tools/                         构建（build-all / build-client / verify-build）、重构校验
                               （verify-refactor / refactor-browser / check-client-literals）、
                               审计（verify-audit / audit-browser / finalize-audit）、打包
                               （pack-all）、发布（bump-version / pin-versions /
                               prepare-publish / publish-npm，npm 调用统一走 npm-cli）、
                               开发实例（dev-setup / dev-start.ps1）、验收（cdp/*）、mock
                               （mock-tts / gpt-sovits-check）、迁移脚本
dev/profile/                   隔离开发实例用的 DSH profile（junction 进 .dsh-dev-home）
docs/                          ADAPTATION / REFACTOR / VERIFICATION / TTS / TTS-CLOUD / DOCK / REPO
docs/refactor/baseline/        迁移前冻结产物（灰度回退用，禁止覆盖）
packages/*/test/               各包的纯函数与契约单测
audit/                         审计产物落脚点（literal-exceptions.json 为静态文案例外清单，
                               其余日志与报告由脚本生成、不入库）
.cnb.yml                       CNB 侧拉取式镜像流水线（见「仓库与镜像」）
.github/workflows/             发 npm 的 publish-npm（打 tag 触发）
```

`node_modules/`、`.dsh-dev-home/`、`.dsh-market-home/`、`.pnpm-store/` 都是本地产物，已 gitignore；
`audit/`、`docs/refactor/` 下由脚本生成的日志、报告与截图同样不入库（`*.log` 已有忽略规则）。

## 6. 配置

七个包均声明 `engines.dsh: 0.2.2-rc.5`，安装及启动由宿主执行兼容性门禁；其它宿主版本需要宿主
自身的显式版本豁免。逐项验收可用一条命令重跑：`node tools/verify-audit.mjs`（使用 Chrome，
自定义位置设 `CHROME_PATH`；必要时在 `.dsh-dev-home/audit-host` 隔离安装官方鉴权验证包，
不增加套件的第三方运行时依赖），原始日志落在 `audit/logs/`。

### 6.1 设置页

设置 →「Fairy 控制台」保留一个宿主导航入口，内部用「通用配置 / Fairy 人设 / 语音服务」三个菜单
组织配置：

| 区块 | 内容 | 存放位置 |
| --- | --- | --- |
| HDD 视觉 | 启用 HDD、配色方案（雾银〔默认〕／淡紫，旧亮青配置自动回落到雾银）、显示主视觉、会话浮球（默认开启）、低功耗、推理滑条用大肥鱼贴图；深浅模式跟随宿主，HDD 旁按钮同步切换宿主主题 | `$DSH_HOME/fairy-visual/settings.json` |
| 身份 | 铃 / 哲 / 自定义（自定义时另有第二助手、家庭成员） | `$DSH_HOME/fairy-visual/identity.json` |
| 语音服务（TTS） | GPT-SoVITS 一键部署（macOS、Windows x64、Linux），完成后手动启动并自动对接，支持取消 / 停止 / 复用与状态标签；OpenAI 兼容云端 TTS / 硅基流动原始音频复刻，模型与音色 ID、WAV / PCM；合成与探活端点、API Key（Bearer）、准确参考原文与原始文件（≤24 MB）、保存 / 测试连接 / 试听 / 清除 API Key | `$DSH_HOME/fairy-voice/tts-config.json`，音频与托管引擎落在 `$DSH_HOME/fairy-voice/runtime/` |
| Fairy 人设 | 自定义人设正文（留空 = 内置参考人设），内联选择 4 份在线参考语料，标签可预览、移除与撤销 | `$DSH_HOME/fairy-visual/persona.json` |

通用配置直接展示五个外观开关与「插件更新」；Fairy 人设包含身份、正文和折叠语料；语音服务从
本地部署 / 云端 API 选择开始 —— 本地自动对接，自定义服务地址收在默认折叠的「高级设置」，
云端显示连接、密钥、模型与音色。朗读直接使用提炼后的回答原文，不再调用语音简报。字体、
14px 设置项、12px 辅助说明、颜色和圆角沿用宿主令牌。支持跨菜单草稿和未保存标记；
身份 / 外观即时保存，人设 / 语音参数显式保存。选择参考文件后可直接播放原件，合成试听仍通过
所选引擎。

插件更新的结果保存在当前浏览器中，热重载后恢复显示；需重启、失败与回滚均有提示，查询超时
可重试，本地来源是否支持在线更新由宿主判断。

### 6.2 配置如何进入模型

- **人设**以 `fairy:persona` **section**（`order: 100`，`interpolate: false`）注入系统提示词，
  `text` 是函数 → **每次组装都会重新求值**，保存后下一条消息即生效，不用重启。
  `/dsh-fairy/persona/probe` 会跑一次真实组装，回报 `sectionNames`、注入长度、身份条款是否命中。
- **身份**（铃/哲/自定义 + 家庭成员）在合成时以「【本次会话身份】…」追加到人设末尾，由
  `src/persona.js` 的 `identityClause()` 生成，不依赖模型猜称呼。
- **参考语料**按随包 `ASSET-BOUNDARIES.json` 的在线允许列表选择与编排，默认编排预算 400 000
  字符，部署可调整；离线或生成素材不会进入在线提示词。随包可选的在线语料是
  `behavior/fairy_behavior_rules.json`、`style/fairy_speech_style.json`、
  `style/fairy_voice_model.json`、`personality/fairy_world_view.json` 四份。
- **内置人设**已将必要的身份、语气、行为与事实边界精炼进正文，留空即可使用，无需全部插入
  语料。5 份人设设计与校验资料保留用于人工查阅，不自动运行校验；当前不引入离线构建链或
  场景检索编译器。自定义正文优先于内置版本，已有自定义人设需恢复默认并保存才会替换。

编辑框底部的「添加语料」展开名称选择区，点选后收起，已添加标签显示在按钮右侧；点击标签可
预览，× 移除对应语料，删除与恢复默认均可撤销。正文、开关和语料 ID 一次保存，下一条消息生效。
正文与语料分开存储，删除语料不会修改手写正文；历史上已直接追加进正文的语料文本仍保留在正文中。

- **TTS 地址与鉴权**：界面保存的值**优先于** `DSH_FAIRY_TTS_URL` / `DSH_FAIRY_DOCS_URL` /
  `DSH_FAIRY_TTS_APIKEY`，环境变量只是默认值（`/fairy-voice/config` 的 `env.overridden` 会说明
  当前是否被界面覆盖）。搬运整套配置只需拷贝 `$DSH_HOME/fairy-voice/`。
- **API Key 只写不读**：`GET /fairy-voice/config` 永远返回 `apiKey: ""`，只给 `apiKeySet` 与末四位
  掩码 `apiKeyMask`（短密钥完全遮挡）；留空提交表示「保持不变」，清空要点「清除 API Key」
  （`clearApiKey: true`）。设置后探活与合成请求都带 `Authorization: Bearer <key>`，未设置则完全
  不带该头（本地 GPT-SoVITS 不受影响）。Key 以明文存在 `tts-config.json`（与 `voice-brain.json`
  同属本机凭据文件，目录权限 `0700`、文件及临时文件权限 `0600`）。

### 6.3 部署参数

参数写在 `cordis.yml` 对应插件配置中，使用 Standard Schema 校验：

| 插件 | 可调部署参数（括号内默认值） |
| --- | --- |
| visual | `bodyTimeoutMs`（10000）、`maxBodyBytes`（2097152）、`maxCorpusChars`（400000）、`personaSectionOrder`（100） |
| balance | `cacheTtlMs`（60000）、`requestTimeoutMs`（10000）、`usdToCnyEstimate`（7.2）、`credentialRef`（DEEPSEEK_API_KEY）、`deepseekProviders`（deepseek）、`holidayYears`（2026）、`publicHolidayDates`（空） |
| speech | `ttsTimeoutMs`（180000）、`statusTimeoutMs`（3000）、`voiceBriefTimeoutMs`（6500） |
| dock | `controlTimeoutMs`（10000）、`internalTimeoutMs`（12000）、`commandRescanMs`（5000）、`pollIntervalMs`（800）、`profile`（web）、`playwrightCommand`、`browserExecutable` |

时间单位均为毫秒。未来年份的节假日需要补充并核验，未知计价年份或模型显示估算不完整，
不会套用旧价格。日统计通过锁内读改写避免跨进程覆盖，同会话事件按序号去重。崩溃遗留锁会
拒绝继续写入；停止所有共用 home 的实例后清理 `$DSH_HOME/balance-meter-daily.json.lock`
再启动，避免自动清锁误删新持有者的锁。

GPT-SoVITS 的参考音频复刻、`/tts` 流式 PCM、采样率配置与 `/docs` 探活，见
[docs/TTS.md](docs/TTS.md)；云端协议与复刻流程见 [docs/TTS-CLOUD.md](docs/TTS-CLOUD.md)。

### 6.4 宿主路由

| 包 | 路由 |
| --- | --- |
| visual | `GET/PUT /dsh-fairy/settings?ns=<fairy-visual\|fairy-identity\|fairy-persona>`、`GET /dsh-fairy/diag`、`GET /dsh-fairy/persona`、`GET /dsh-fairy/persona/probe`、`GET /dsh-fairy/persona/corpus`、`GET /dsh-fairy/persona/corpus/file?id=`、`POST /dsh-fairy/report` |
| speech | `/fairy-voice/config`、`/fairy-voice/config/update`、`/fairy-voice/reference`、`/fairy-voice/engine`、`/fairy-voice/status`、`/fairy-voice/prepare`、`/fairy-voice/tts`、`/fairy-voice/deployment`、`/fairy-voice/brain/status`、`/fairy-voice/brain/config`、`/fairy-voice/brain/brief` |
| dock | `/browser-dock/state`、`/browser-dock/events`、`/browser-dock/frame`、`/browser-dock/control`（需控制 token 与会话归属，鉴权约定见 [docs/DOCK.md](docs/DOCK.md)） |

## 7. 开发

```sh
pnpm install                    # 根目录：构建工具链与七个 workspace 包
pnpm typecheck                  # 存量兼容类型 + 新能力严格契约
pnpm build                      # 五包 TypeScript/React 前端 → module-loader 产物
pnpm verify                     # 校验 bundle 形态、id、裸 require 白名单
pnpm test                       # 各包 test/*.test.js
pnpm refactor:check             # 类型 + 构建 + 单测 + 静态文案 + 离线打包
pnpm refactor:check --browser    # 追加真实 Chromium 新旧对照（需本机 Chrome）
pnpm audit:check                # 追加官方鉴权、浏览器审计与报告检查
```

隔离开发实例（独立 DSH_HOME，不碰 `~/.dsh`）：

```powershell
node tools/dev-setup.mjs
pwsh -File tools/dev-start.ps1 -Port 3400             # 起服务并打印带 token 的 URL
pwsh -File tools/dev-start.ps1 -Port 3400 -WithChrome  # 同时起 CDP 9222，供 tools/cdp/* 用
pwsh -File tools/dev-start.ps1 -Port 3400 -WithBalance # 允许余额卡读真实凭据文件（opt-in）
```

手工起也可以，注意两点：`dsh web` 子命令自带 profile 语义，直接 `dsh web` 会以 `web`
profile 启动；且 `--profile` 与 `DSH_PROFILE` 不能同时给。

```powershell
$env:DSH_HOME = Join-Path (Get-Location) '.dsh-dev-home'; Remove-Item Env:DSH_PROFILE -ErrorAction SilentlyContinue
node node_modules\@deepseek-ai\dsh\lib\bin.js --profile fairy-dev --no-open --port 3400
# token 在 .dsh-dev-home\boot-NN.log 里：token=([A-Za-z0-9_\-]+)
```

从 0.1.1 迁到 0.2.x 时必须改掉的不兼容点见 [docs/ADAPTATION.md](docs/ADAPTATION.md)。

### 推理强度座（第三方插件）

参考项目的「模型与推理强度」弹窗不是参考仓库自写，而是
[`dsh-reasoning-effort`](https://github.com/HanaAyane/dsh-reasoning-effort) 插件
（参考站用 0.1.1 时代的 `0.6.2`）。本 dev profile 装的是作者为 0.2.x 重写的
`@ayanehana/dsh-reasoning-effort@0.9.0`（`dev/profile/package.json`，同时列入
`dsh.profile.bundles`）。

该版本在 0.2.x 上会走「包装原生模型按钮」的分支，而它按 `menu.aria` 这个字典键去匹配原生菜单
—— 原生菜单的 aria 是「模型与推理等级」，字典里只有 `model.menuAria`，永远匹配不上，于是推理
面板静默缺失。参考项目那张 `.re-model-menu` 来自同一份代码的 **fallback** 分支
（`AdvancedModelSelect`），因此开发环境用一次性补丁让它落到 fallback：

```powershell
node tools/patch-reasoning-effort.mjs          # 幂等；重装插件后再跑一次
node tools/patch-reasoning-effort.mjs --check  # 只检查是否已打
```

我们只替换座位的来源，不改插件语义；主题侧只加了两类样式：恢复
`--dsh-composer-model-text-display`（composer 行是 `display:contents`，原生
`container-type:inline-size` 会量到 0 宽而退化成纯图标），以及把推理等级与刻度提到
WCAG 4.5:1 以上。

## 8. 验收

主题层的每一项结论都有对应的可复跑脚本（真实 Chromium + CDP 数值断言，不是截图目测）：

| 脚本 | 验什么 |
| --- | --- |
| `node tools/cdp/parity.mjs <refUrl> <candUrl>` | 34 项探针逐项对账参考实现与移植版（tokens / 属性 / 计数 / 网格 / 几何 / Hero clip） |
| `node tools/cdp/persona-check.mjs <url>` | 人设 / 身份 / 语料 / TTS 配置的只读不变量 |
| `node tools/cdp/reasoning-check.mjs <url>` | 推理强度座 15 项不变量 |
| `node tools/cdp/settings-check.mjs <url>` | 真实宿主设置面板：三个菜单、插件更新、窄屏不溢出、主题令牌 |
| `node tools/cdp/zzz-check.mjs [url]` | 低功耗与减动的写入预算、插件更新夹具、主题截图与更新结果 |
| `node tools/cdp/deployment-check.mjs` | 一键部署按钮、阶段状态、自动端点、停止与重启（替代引擎，不验真实模型） |
| `node tools/cdp/tts-auth-check.mjs <hostUrl> <mockAuthUrl>` | API Key 落盘、不回显、`Authorization` 头与清除行为 |
| `node tools/cdp/voice-e2e.mjs <url>` | `/fairy-voice/status` → `/tts` → 实际播放 → 音频控件几何 |
| `node tools/mock-tts.mjs --port=9881` | GPT-SoVITS 兼容的假 TTS，用来验完整语音链 |

除 `mock-tts` 外都需要一个能打开的隔离实例：[开发](#7-开发) 里 `dev-start.ps1` 打印的 URL 即可；
走 CDP 的探针（`parity`、`persona-check` 等）要用 `-WithChrome` 起 9222。
`gpt-sovits-check.mjs` 会真实下载并安装 GPT-SoVITS（需联网与数 GB 空间），只验启动与合成，
不评价音色相似度。浏览器路径默认 macOS 的 Google Chrome，其它平台设 `CHROME_PATH`；
`zzz-check.mjs` 目前仍写死 macOS 路径，跨平台跑之前要先改那一行。

工具清单、一致性现状、已验证行为、差异归因见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。
浏览器对照与审计的结果写在 `docs/refactor/`、`audit/` 下的本地产物里，由脚本重新生成，不入库。

## 9. 打包与发布

发布到 npmjs 交给 [`.github/workflows/publish-npm.yml`](.github/workflows/publish-npm.yml)：
**打 tag 就发**，也可以在 GitHub 页面手动跑一次（默认只 dry-run）。

```powershell
git tag v0.1.5; git push origin v0.1.5            # tag 跟着锚包版本走，如 v0.1.5
gh workflow run publish-npm --repo zhileyo/dsh-fairy-next   # 手动：默认 dry_run=true
gh workflow run publish-npm --repo zhileyo/dsh-fairy-next -f dry_run=false   # 真发
```

工作流顺序：`pnpm install --frozen-lockfile` → `prepare-publish.mjs --dry`（先审计每个包会发
哪些文件）→ `pin-versions.mjs` → `build-all` → `verify-build` → `pack-all.mjs`（打出七个 tarball
和 `pack-manifest.json`）→ `publish-npm.mjs --dry-run` 或 `publish-npm.mjs` → 建 GitHub Release
（只在那次是打 tag 时）。发的是**这一步打出来的 tarball**，不是包目录：本地验过的字节就是
registry 收到的字节。顺序是 contracts → visual → startup → balance → speech → dock → 锚包
（依赖在前）；registry 上已存在的 `name@version` 直接跳过，所以重复触发是安全的。

Release 页只挂**锚包**那一个附件（用户本来就只装它，六个子包内联在里面），已经存在的 tag
直接跳过；不装 npm 的人从 [Releases](https://github.com/zhileyo/dsh-fairy-next/releases) 下这一个
就够。想单独装某个子包的人去 npm 拿——那六个名字仍然逐个发布。

```powershell
node tools/pack-all.mjs --install-test           # 本地：打包 + 装一遍核验
node tools/publish-npm.mjs --dry-run             # 本地：走完检查，不上传
```

稳态的发布凭据是 **OIDC（Trusted Publisher）**，仓库里不需要任何长期 token：工作流用自己的
`id-token: write` 身份向 registry 换一枚短时令牌。七个包是独立名字，关系也是逐包登记的，
漏配的那个会以 `ENEEDAUTH` 失败、看起来像整个工作流坏了 —— 所以用工具配，别手点七遍：

```powershell
node tools/trust-publisher.mjs            # 七个包一次配好（要 npm >= 11.15 的 npm trust）
node tools/trust-publisher.mjs --check    # 只读现状
```

账号开了 2FA，所以命令会先打印一条 `https://www.npmjs.com/auth/cli/<authId>` 链接，点开确认即可
（链接约 5 分钟失效）。第一包的授权页上勾「Skip two-factor authentication for the next 5 minutes」
能让后面六个直接返回 201；但别先开一堆窗口再逐个点 —— 那段时间 npm 会把之前挂起的 authId
全部作废。绕过 2FA 的 granular token（`npm_…`）走不了这条路，registry 的原话是
`Granular access tokens that bypass two-factor authentication may not perform this action`
（[原因](https://gh.io/npm-gat-bypass2fa-deprecation)）。

配好之后**要在 2 天内完成一次发布**：npm 用第一次成功发布把关系绑定到仓库的不可变身份，
超时作废、只能删掉重配。现在七条都生效了（`permissions: publish, stage publish`）。

工作流用 Node 24 自带的 npm 11 —— Trusted publishing 要求 npm ≥ 11.5.1，Node 22 自带 npm 10，
换不到 OIDC 令牌。也别给 `setup-node` 设 `registry-url`：那会写一行
`_authToken=${NODE_AUTH_TOKEN}` 到 `.npmrc`，而 OIDC 这条路上那个变量必须为空。

**首版靠 token 引导，这是一次性的历史包袱**：Trusted Publisher 只能挂在已经存在的包上，
所以 `0.1.0` 是这么发的：

1. npm 网页上建一个 granular token（Packages 读写、允许绕过 2FA、有效期压到几天），
   `gh secret set NPM_TOKEN --repo zhileyo/dsh-fairy-next`；
2. 手动跑工作流，`dry_run=false` + `bootstrap_token=true` —— 把 token 写进 runner 的
   `.npmrc`，再把七个 `0.1.0` 发出去（已存在的版本会自动跳过，可重复跑）；
3. 包存在之后给七个包建 Trusted Publisher。

这三步现在都拆掉了：`0.1.2` 之后 secret、`bootstrap_token` 输入和那个认证步骤都已删除，
工作流里还加了一条断言，发现 `.npmrc` 里冒出 `_authToken` 就直接失败 —— 否则 OIDC 会被
静默绕过，发布身份不再来自工作流。

打包前提：

- 七个包**同一个版本号**（七份 `package.json` 里始终一致，别单独改某一个），一起发。改版本只走
  `node tools/bump-version.mjs <x.y.z>`：它同时改七份 manifest 与锚包的 `^` 范围，之后记得
  `pnpm install --lockfile-only` 并把锁文件一起提交（importers 记的是依赖声明）。锚包声明的范围
  必须覆盖得住这一批发出的版本，否则装上后内部依赖会解析到旧包（原因见
  [包与目录](#5-包与目录)）；
- **整套零第三方运行时依赖**：七个包的 `dependencies` 只允许指向套件内的包（`peerDependencies`
  是宿主提供的 `@deepseek-ai/cordis`，不算在内）。所以 `bundleDependencies` 内联完六个子包之后，
  锚包的 tarball 就是自足的——装上它不需要再从 registry 解析任何东西（0.1.5 起：朗读用的
  markdown 提炼器自带在 `packages/dsh-fairy-speech/lib/server/markdown-speech.js`，不再依赖
  `mdast-*` 那 59 个传递依赖）。这条由 `packages/dsh-fairy-next/test/bundle.test.js` 与
  `pack-all --install-test` 的 `--offline` 安装共同守住；真需要第三方包时，先想清楚单包分发
  还成不成立。
- `pack-all` 按依赖顺序把七个包打到 `.dsh-market-home/pkgs`，并校验三件只有打出来才看得见的
  事——`files` 里写的条目真的在包里、`main`/`exports` 指向的文件也在包里、锚包声明的范围覆盖
  得住这一批的版本；声明了 `bundleDependencies` 的包还会把子包按**已打好 tarball 的文件清单**
  复制进自己的 `node_modules` 再 pack（打完就删），并核对每个子包真的进了 tarball。
  `--install-test` 再把这批 tarball 以 `--offline` 装进临时目录核一遍：版本、`main`/`exports`、
  从锚包按名字解析内联子包，以及装完后的 `node_modules` 顶层**只有这七个包**。别用 `pnpm pack`：
  那是 pnpm 自带的“把当前目录打成包”，会把整个 workspace 打成
  `dsh-fairy-next-workspace-0.0.0.tgz`。

## 10. 仓库与镜像

| 角色 | 位置 | 谁能写 |
| --- | --- | --- |
| **真源** | <https://github.com/zhileyo/dsh-fairy-next>（公开） | 开发者本地 `git push` |
| **镜像（只读）** | <https://cnb.cool/zhileyo/dsh-fairy-next> | 只有 `.cnb.yml` 的 git-sync 流水线 |

```powershell
git push origin main             # origin = GitHub，只往这里推
```

CNB 是**拉取式**镜像：CNB 自己的 `.cnb.yml` 每天 04:00（Asia/Shanghai）用
[`tencentcom/git-sync`](https://cnb.cool/cnb/plugins/tencentcom/git-sync) 的 pull 模式从 GitHub
拉取最新提交，也可以在 CNB 页面手动触发一次。GitHub 侧只有一个发 npm 的工作流，不负责镜像，
也不会反过来推 CNB。

```yaml
main:
  "crontab: 0 4 * * *":
    - name: mirror-from-github
      stages:
        - name: git-sync (pull)
          image: tencentcom/git-sync
          settings:
            target_url: https://github.com/zhileyo/dsh-fairy-next.git
            sync_mode: pull
```

拉取是逐字节镜像，所以**两边 commit SHA 完全一致**，可以直接比对。`.cnb.yml` 本身也因此躺在
GitHub 仓库里——它就是镜像机制本身，不是噪音。

建仓只需要人工搬一次历史（CNB 云端导入 GitHub 地址，或者在空仓上 `git push cnb main`）：
CNB 得先在分支里读到 `.cnb.yml`，才知道有这条拉取流水线。之后就是纯拉取、每次都是快进，
**不需要任何 `--force` 推送**。迁移步骤与 `cnb` CLI 用法见 [docs/REPO.md](docs/REPO.md)。

## 11. 待办

- [x] 五包前端迁移到 React + TypeScript，`lib/client.js` 全部由构建生成
- [x] 单包分发：只装锚包 tarball，六个子包内联进它的 `node_modules/`，`--offline` 安装零传递依赖
- [x] 市场式一键停 / 起（禁用锚包插入的五个 id → 全部下线；恢复后重新上线）
- [x] 语音服务配置界面、身份条款注入、自定义人设 + 在线语料按允许列表开放
- [x] 语音端到端链路（mock TTS 已验证；换成真实模型只需改 `DSH_FAIRY_TTS_URL`）
- [x] 中英 i18n 与 `prefers-reduced-motion` 的逐项回归
- [x] 三个 UI 缺陷：眼睛大小滑条不生效、输入框选不了模型、头部控件位置 / 间距
- [ ] M5 真实宿主灰度验收（零视觉差异 + 全功能矩阵），门槛见 [docs/REFACTOR.md](docs/REFACTOR.md)
- [ ] 接真实 GPT-SoVITS 引擎，核对版本、音频格式和采样率——见 [docs/TTS.md](docs/TTS.md)
- [ ] 真正走一遍插件市场的 catalog 安装（当前用 tarball + patch 覆盖层等价验证）
- [ ] 参考语料的「按需切片」（当前只有整份插入；参考项目由 `fairy-core.runtime` 按场景抽样）

## 12. 贡献

改动前先读 [AGENTS.md](AGENTS.md)：构建/校验/隔离实例的全部命令、必须守住的运行时契约
（路由前缀、`localStorage` 键、CSS 前缀、`$DSH_HOME` 目录）、以及 `.cnb.yml` 只能做拉取
镜像这条硬约束都在那里。

- 开发只推 GitHub：`git push origin main`；CNB 是只读镜像，规则见 [仓库与镜像](#10-仓库与镜像)。
- 提交信息用 conventional commits（`feat:` / `fix:` / `docs:` / `chore:` / `ci:`）。
- 改主题或布局后跑一次 `node tools/verify-build.mjs`；有 Chromium 时再跑
  `tools/cdp/parity.mjs` 与 `tools/cdp/audit.mjs`（见 [docs/VERIFICATION.md](docs/VERIFICATION.md)）。
- 问题与建议走 [Issues](https://github.com/zhileyo/dsh-fairy-next/issues)。

## 13. 许可

Apache-2.0，见 [LICENSE](LICENSE)。上游出处、逐项改动（20 条）、第三方组件许可与
《绝区零》相关名称/形象的使用边界都在 [NOTICE](NOTICE) 里——它就是本仓库唯一的
归属与声明文件。
