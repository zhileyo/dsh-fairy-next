# 前端重构实施与迁移规范

本文针对本仓库五个运行前端：visual、dock、speech、balance、startup。锚包与 contracts 没有独立 UI。固定验收宿主为 **DSH 0.2.2-rc.5**，七包版本保持 0.1.5。

## 目标、依据与兼容边界

目标是将全部前端源文件迁移至 React + TypeScript，并统一客户端构建、Cordis 注册、依赖注入与资源归属。React 组件继续使用原有节点、props、key、事件处理器；TSX 文件保留原有 `jsx/jsxs` 表达式，它们本来就是 React 的 JSX 运行时调用，不必为了语法形式重写节点。

官方指 DeepSeek Harness 维护方：

- [开发基础](https://deepseek-harness.github.io/deepseek-harness/develop/basic/)：TypeScript、客户端 React、插件的 `apply` / `inject`、Context 服务与生命周期。
- [插件实践](https://deepseek-harness.github.io/deepseek-harness/develop/practice/)：Definition / Provider / Consumer 三角色用于需要独立演进、替换实现的能力；一个包可以承担多个角色，不要求为每个角色新建包。
- [官方客户端架构约定](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/AGENTS.md)：对象与渲染职责分离、通过服务和槽位扩展、实例拥有状态与资源。主干约定只作为设计依据，API 可用性以固定宿主包为准，不能直接迁入主干新接口。

以下内容冻结：所有 CSS/SVG、字号与颜色、布局与断点、文案、DOM 层级与属性、槽位 ID/order、路由、配置格式、localStorage 既有键、请求协议、按钮行为、请求和动画时序。新增迁移开关不出现在产品界面，不改变用户操作流程。

**零视觉差异与功能 100% 对齐是发布门槛，不能仅凭类型检查或既有测试宣布达到。** 静态一致性、模拟宿主回归与真实宿主验收分别记录。迁移前审计记录中的旧缺陷也属于基线：启动旧 API、余额币种/费率、回复 WAV/PCM、配置并发问题应另立修复变更，不在重构中静默改变。

## 阶段与验收门槛

| 阶段 | 交付 | 进入下一阶段的条件 |
| --- | --- | --- |
| M0 基线冻结 | 五个旧 bundle、SHA-256 清单、功能矩阵、固定宿主 | 校验旧 bundle 哈希；既有功能与已知缺陷均入册 |
| M1 工具链与契约 | TS/TSX 构建、类型检查、共享服务契约、现代/旧版选择器 | 五包通过 module-loader 校验；无新增第三方运行时依赖 |
| M2 小包迁移 | startup → balance → dock | 原请求、状态、DOM 和交互回归通过；旧实现可独立回退 |
| M3 核心迁移 | visual → speech；控制器/渲染分离；语音传输三角色 | 槽位不重复；同作用域仅一套实现；语音状态按实例隔离 |
| M4 一致性与生命周期 | 新旧运行对照、卸载测试、打包离线安装 | 新旧功能矩阵全部有证据；资源释放；七包离线安装且无第三方运行依赖 |
| M5 真实宿主灰度 | 同宿主/同数据/同设备像素及完整操作流对照 | 所有场景零视觉差异、零非预期功能差异；未验证项清零 |
| M6 收口 | 移除兼容副本的独立变更、后续类型细化 | 灰度验收完成且回退观察期结束；移除前另留可安装旧 tarball |

M5 是上线验收条件。没有真实宿主、模型与 TTS 端到端证据时，只能交付可验收候选代码，不能把 M5 写成通过。

## 增量迁移顺序与依赖

```mermaid
flowchart LR
  A["基线/构建/共享类型"] --> B["startup"]
  A --> C["balance"]
  A --> D["dock"]
  A --> E["visual"]
  E --> F["speech"]
  B --> G["一致性/卸载/离线打包"]
  C --> G
  D --> G
  F --> G
  G --> H["真实宿主灰度验收"]
```

startup 不渲染 UI，先验证工厂与生命周期；balance 渲染侧栏槽位并监听 visual 的文档事件；dock 有独立 overlay、SSE/回退轮询和拖拽；visual 是样式、吉祥物、输入坞与设置入口的所有者；speech 依赖 visual 的语音简报挂载点，因此在 visual 后验收。

每包迁移顺序：保留原产物 → 提取源码 → 仅改模块与类型语法 → 重建 → 比对渲染与请求 → 验卸载 → 纳入组合回归。不能边迁移边调整 CSS、替换组件库或修复业务缺陷。

## 源码与构建接入

五包统一维护 `packages/<包>/src/client/*.ts(x)`；`lib/client.js` 全部成为生成产物。visual/dock 服务端 `src/*.js` 继续按原方式复制，其他服务端不迁移。

`tools/build-client.mjs` 优先寻找 `entry.ts` / `entry.tsx` / `index.tsx` / `index.ts`。TypeScript 先擦除类型，再由 Rollup 打成宿主要求的 classic script：

```js
window.__ModuleLoader__.load({
  id: 'dsh-fairy-speech',
  factory: (require) => { /* 返回 Cordis 插件导出 */ }
});
```

运行时 React、React DOM、Cordis 与平台组件由宿主提供。套件内部模块在构建时内联，不能留下相对 `require()`；不能把第三方库加入七包的 `dependencies`。构建工具、React 类型以及 Node 单测用的 `react` / `react-dom` 只放根 `devDependencies`，不进七个包。

开发命令：

```sh
pnpm install
pnpm typecheck
pnpm build
pnpm verify
node --test packages/*/test/*.test.js
node tools/pack-all.mjs --install-test

# 一次执行并保留完整验收日志；--browser 可选，要求本机已有 Chromium/Chrome
pnpm refactor:check --browser
```

浏览器脚本使用 `playwright-core`，不下载浏览器。macOS 默认使用 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`；
其他系统设置 `CHROME_PATH` 指向浏览器可执行文件。`node tools/verify-refactor.mjs --browser` 与上述命令等价，
适用于本机全局 pnpm 启动脚本异常的环境。原始日志保存到 `docs/refactor/logs/`，截图、DOM 和浏览器结果保存在
`docs/refactor/browser/`。浏览器测试不读取用户配置和凭据，不连接真实模型/TTS。

类型策略：公开能力、插件上下文、状态对象先定义明确契约。存量 DOM 投影和 JS 控制器的动态成员保留兼容注解，根类型检查暂不强制 `noImplicitAny`、`strictNullChecks`；这不等于完整强类型重写。新的传输能力与生命周期适配必须独立通过严格类型检查，后续收紧存量类型只能改可擦除注解，不改运行行为。

## Cordis 注册、注入与生命周期规范

宿主加载仍由每包 `package.json` 的 `dsh.client.inject` 声明所需平台插件；客户端导出的 `inject` 声明服务名，两者不是同一份列表。保留原服务依赖和槽位 ID，不能把 npm 包名当 Context 服务名。

```ts
import type { FairyClientContext } from '../../../dsh-fairy-contracts/client-services'

export const inject = ['slots', 'sessions']
export function apply(ctx: FairyClientContext) {
  ctx.effect(() => {
    const resource = acquireResource()
    return () => resource.dispose()
  }, '有明确资源归属的诊断名称')
}
```

`acquireResource` 是接入示意，实际每包使用既有资源工厂。没有自主异步初始化需求的插件，不增加无意义的 `ready` 钩子。`ctx.effect` 管理安装/卸载，`ctx.inject` 管理依赖到达/移除后的子作用域。服务必须在声明依赖的作用域读取，子作用域撤销时释放其组件、监听器与请求。

React `useEffect` / `useLayoutEffect` 负责组件级订阅、观察器、轮询和音频工作；Cordis 负责插件级控制器、设置句柄、样式与子插件。不要把组件 effect 又注册到插件 effect 中，造成两套所有者。

| 所有者 | 资源 | 释放位置 |
| --- | --- | --- |
| visual 插件实例 | 设置句柄、控制器、transition/mascot 对象 | `ctx.effect` → 句柄 dispose / controller dispose |
| visual 组件与 DOM 子系统 | geometry、拖拽、observer、RAF、scrollbar | 原组件 cleanup / 原 lifecycle scope |
| balance 组件 | 请求 controller、可见性监听、计时器、session 订阅 | poller.dispose |
| dock 组件 | SSE、回退轮询、拖拽监听、请求 | 原 effect cleanup；样式归 Cordis |
| speech 子作用域 | active-session/timeline/availability 状态、槽位、hub React root | 子作用域 effect cleanup |
| speech 播放组件 | AudioContext/source、请求 scope、自动重试 | 原播放器 stop / effect cleanup |
| startup 插件 | workspace baseline 订阅 | starter.dispose |

所有新增释放函数须可重复调用。晚到异步结果不得重新注册资源。对会改变原正常操作时序的生命周期修复，必须独立记录差异，不能借“生命周期规范”隐藏功能变更。

## 三角色的限定范围

仅对**语音 HTTP 传输能力**采用三角色：

| 角色 | 位置 | 责任 |
| --- | --- | --- |
| Definition | contracts/client-services.ts：FairySpeechTransport | 定义 prepare/status/stream 的入参、返回值与取消信号 |
| Provider | speech/src/client/transport-provider.ts | 保留原 `/fairy-voice/*` 请求，提供 `fairySpeechTransport` 服务 |
| Consumer | speech/src/client/index.tsx | 依赖服务契约，拥有播放策略、状态与 React 组件 |

默认 Provider 与 Consumer 同包，不扩张七包拓扑。作用域已有替换实现时使用已有服务。替换 Provider 可以用于协议适配、测试 HTTP、其他 TTS 网关；Consumer 不 import Provider 的实现类。默认安装处可以 import 默认插件模块进行组装。

外部 Provider 的类型入口为 `import type { FairySpeechTransport } from 'dsh-fairy-contracts/client-services'`；
这是仅类型导出，运行时不加载 TypeScript，也不新增 React/Cordis 运行依赖。

```ts
// 默认组装
if (!ctx.get('fairySpeechTransport')) ctx.plugin(transportProvider)
ctx.inject(['fairySpeechTransport'], (scope) => {
  // 只有这个子作用域读取 scope.fairySpeechTransport 并安装 Consumer。
})
```

替换实现应在加载 Consumer 前提供同名服务，或者利用 Cordis `isolate` 在独立作用域试验。禁止在已有消费者运行时覆盖同名服务对象；更换 Provider 通过正常卸载/注册触发消费者子作用域重建。

主题、余额卡、启动选择、浏览器 UI 和设置面板目前没有独立可替换实现需求，保持普通插件内模块；不拆成 Definition/Provider/Consumer。React 对象/渲染职责分离属于组件结构，不是扩大业务三角色的理由。

## 新旧并行、灰度与回退

冻结旧产物在 `docs/refactor/baseline/<包>.js`，构建前按 `manifest.json` 的 SHA-256 校验。构建将旧工厂内联到同一客户端 bundle。新旧代码同时存在于产物，但工厂执行前只选择一套；不能同时挂载同名槽位、样式或发起两套请求。

开关键：`dsh.fairy.frontend`，值为 JSON。原有存储键与配置不改变。该开关只在页面加载时读取，运行中切换后须刷新，不做原地卸载切换。

```js
// 全量回退
localStorage.setItem('dsh.fairy.frontend', JSON.stringify({ default: 'legacy' }))
location.reload()

// 按包灰度：其余包仍走旧实现
localStorage.setItem('dsh.fairy.frontend', JSON.stringify({
  default: 'legacy',
  'dsh-fairy-startup': 'modern',
  'dsh-fairy-balance': 'modern'
}))
location.reload()

// 使用默认的新实现
localStorage.removeItem('dsh.fairy.frontend')
location.reload()
```

解析失败、存储不可用或无开关时使用新实现。全旧 → startup/balance → dock → visual → speech → 全新，逐阶段执行同一功能矩阵；不能随机分流写配置，也不自动回退失败请求，避免一条用户操作被执行两次。测试组以独立 profile 和同源独立浏览器上下文隔离。

回退不迁移、不删除数据：新旧配置与路由完全相同。灰度期间禁止更改配置 schema。任何像素/行为差异先切回旧实现，再按基线复现；旧实现也失败的记录为存量缺陷，不因此豁免新实现的额外差异。

内联旧工厂增加产物体积，必须在真实宿主测量加载/解析时间。灰度后移除旧副本需要独立交付，不在验收完成前提前删除。

## 功能矩阵与验证要求

| 模块 | 必测操作与状态 | 一致性证据 |
| --- | --- | --- |
| visual 主题 | HDD 开关、暗/亮、低功耗、重载、设置加载/失败 | 文档属性、computed style、截图、保存 payload |
| 吉祥物 | 显示/隐藏、缩放边界、速度档、thinking/comforting/normal | SVG/CSS 原文、几何值、固定时钟帧截图 |
| 输入坞 | 输入、附件、发送、停止、撤销重做、模型/工作区、滚动到底、拖高 | 节点层级、键盘/鼠标路径、请求与状态轨迹 |
| 侧栏 | 展开/折叠、resize、历史切换、滚动条 | 布局矩形、槽位、选中项与滚动值 |
| 控制台 | 视觉设置、身份、人设语料、TTS 配置、试听、简报 | 所有控件值/禁用状态/文案、POST/PUT 内容 |
| balance | 可用/不可用、费用为零/小数、大 token、折叠、隐藏/恢复 | 卡片 HTML/样式、请求频率、取消轨迹 |
| dock | 激活/无画面、多标签、固定/最小化/关闭、接管、鼠标/键盘 resize | SSE→轮询时序、请求、截图与尺寸 |
| speech | 手动播放/停止、暂停继续、自动朗读、音量、会话切换、长回复/简报 | 控件 DOM、事件、PCM 请求/调度、取消与音频资源 |
| startup | baseline 未就绪/就绪、恢复会话、空选择、重复 apply | 清除/启动次数与订阅释放；固定宿主已知差异另记 |
| 全套 | 热卸载/重新加载、服务缺失/恢复、设置并发、网络失败 | 槽位数量、listener/timer/observer/audio/root 归零 |

浏览器矩阵至少覆盖中/英文宿主、暗/亮、桌面/窄屏、侧栏展开/折叠、有无会话、`prefers-reduced-motion`。同一浏览器版本、视口、DPR、字体、数据和随机种子，固定时间后截图；动态动画通过固定时钟和相同帧比对，不能简单屏蔽动画区域来宣布零差异。

验收门槛：静态 CSS/SVG 和渲染树无差异；确定性截图 changed pixels = 0；操作后状态与请求序列相同；没有新增 console error；业务取消与卸载无新增残留；module-loader 校验通过；tarball 离线安装与第三方依赖断言通过。

模拟宿主验证只能证明所覆盖状态，不能代替真实宿主 Slots、真实音频授权、模型响应、系统语音和跨版本行为验收。审计中的 92 个测试也不是完整 UI 保证。

## 风险与处理

| 风险 | 处理 |
| --- | --- |
| 机械迁移漏导出/改变导入时机 | 全包构建；逐个工厂启动；新旧请求/槽位轨迹比较 |
| 旧代码副本掩盖测试失败 | 测试从现代实现边界读取；运行测试显式检查实际选择结果 |
| 两套实现同时执行 | 在工厂最前面选择；测试请求和注册次数；禁止页面内热切换 |
| TS 通过但动态字段错误 | 公共契约 + 原业务回归；兼容类型不作为正确性证明 |
| Cordis scope 撤销后异步回写 | 明确所有者与 cleanup；迟到结果、卸载/重挂用例 |
| 原缺陷与新差异混淆 | 对照同一旧实现；审计问题引用保留；业务修复另立变更 |
| 产物体积/解析成本增加 | 记录 bundle 字节；真实宿主测量；观察期后独立移除旧工厂 |
| 包拓扑与发布兼容破坏 | 七包不升版本、不新增运行依赖；pack-all 离线验；发布仍走既有 OIDC 流程 |

## 重构阶段的历史验收记录

机器验证的命令、结果与范围见 `docs/refactor/verification.json`，浏览器证据见
`docs/refactor/browser/results.json`，静态证据见 `docs/refactor/literals.json`；三份都由
`pnpm refactor:check`（加 `--browser` 时含浏览器）重新生成，属本地产物，不入库。

| 阶段 | 本次状态 | 已有证据 / 剩余工作 |
| --- | --- | --- |
| M0 | 完成 | 五包冻结工厂与 SHA；原业务/缺陷基线入册 |
| M1 | 完成 | 五包 module-loader；兼容类型 + 新契约严格类型；根工具链锁文件 |
| M2 | 代码及针对性验证完成 | 三包 TS 源码；启动/余额/浏览器行为测试；组合浏览器对照 |
| M3 | 代码及针对性验证完成 | visual Controller 与渲染分离；speech 三角色/实例归属；服务撤销/恢复/多实例测试 |
| M4 | 部分完成 | 98 项测试、132 段 CSS/SVG 原样、七包离线安装；全功能矩阵待真实宿主补齐 |
| M5 | 待验收 | 固定宿主全部操作流、英文宿主、舞台/输入坞、真实模型/TTS/接管与加载性能 |
| M6 | 未开始 | 灰度通过及回退观察期结束后，独立移除兼容副本 |

本次浏览器使用真实 React 与 Chrome，替代宿主 Slots/服务与 HTTP，覆盖暗色桌面、亮色桌面、
暗色窄屏折叠侧栏减动模式。控制台、余额卡、Dock 在初始/固定并键盘缩放/最小化三个状态的
**9 组新旧整页 PNG 字节与 DOM 相同**；固定、缩放、最小化、展开、接管和关闭的控制请求一致，
主题切换的保存 payload/文档投影与音量键盘调整后的 localStorage 值一致，双方 console error 均为零。
读取路由集合一致，轮询次数不参与像素结论。配置就绪后才统一挂载渲染，加载态未在这批截图中验收；
语音控件使用空会话投影，平台图标由模拟宿主提供，不能据此证明真实会话播放/音频链路一致。
CSS 无限循环动画等待暂停就绪后取同一 1000ms 时钟帧，有限过渡等待结束；所有区域均保留在截图中，
未通过屏蔽动画区域来消除差异。Chrome 使用相同的色彩配置与软件渲染设置。

静态文案比对允许 Rollup 移除 `default` / `__esModule` 元数据及未调用的 `locale` /
`sessionItems` 辅助函数字符串；允许项显式记录于检查脚本，不代表界面文案有改动。
全部既有 92 项测试保留，新增 6 项针对基线/回退/现代工厂/Cordis服务与实例作用域的测试。
机器验证不能替代真实宿主全量像素、完整输入坞、真实模型/音频/外部接管验收。

最终真实宿主验收按以下步骤执行：

1. 固定 DSH 0.2.2-rc.5、相同 Chrome/字体/DPR/视口，使用隔离 profile 和同一配置/会话快照。
2. 从 `.dsh-market-home/pkgs/` 安装锚包候选 tarball，按“新旧并行、灰度与回退”先全旧再逐包切换；每次刷新。
3. 对功能矩阵逐行执行操作，并以 `tools/cdp/settings-toggles.mjs`、`verify-composer.mjs`、
   `session-switch.mjs`、`i18n-motion.mjs`、`voice-e2e.mjs` 等现有探针补充数值证据；
   模型/TTS/外部接管必须使用可控真实服务。探针启动方式见 [VERIFICATION.md](VERIFICATION.md)。
4. 每项记录旧/新截图、computed style/几何值、配置和请求序列、卸载资源数量，以及差异是否旧缺陷；
   同时测量 bundle 加载/解析与操作延迟，特别检查内联旧工厂带来的体积开销。
5. 全部未验收项清零后才批准 M5；有新差异立即按包回退并复现，保持配置 schema 与版本不变。

当前交付是**可继续验收的重构候选**，尚未达到真实宿主“所有功能点 100% 对齐”的发布门槛。

## 审查问题修复后的验收

后续修复了原审查的 67 项问题并处理 12 项风险。逐项状态与证据由 `node tools/verify-audit.mjs`
重跑生成，原始日志与报告落在 `audit/` 下，不入库；当前机器验证摘要见
`docs/refactor/verification.json`。

修复维护五个现代前端与服务端源码，不修改冻结 baseline。错误标签、键盘焦点、
减动行为、在线语料范围、设置失败回滚等变化是本轮明确的缺陷修正；
上节 9 组新旧像素相同只描述重构阶段，不作为修复后新实现的声明。
现代主题读取官方 `uiSession.adapter.current`，在会话绑定加载间隙也立即按导航 ID
清理旧目录投影。试听与播放器遵守 `X-Fairy-Sample-Rate`，WAV 按容器解码。

通过 `node tools/verify-audit.mjs` 重新执行类型、构建、全部测试、精确静态例外、
七包离线安装、官方鉴权、Chromium交互与报告链接验证。原始日志保存在 `audit/logs/`。
冻结旧前端仍保留历史缺陷；灰度回退时必须识别该边界。
真实账号余额、付费模型、真实 TTS 权重与其他操作系统桌面不属于本轮已执行证据。
