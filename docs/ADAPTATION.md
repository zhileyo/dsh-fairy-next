# DSH 版本适配

当前目标为 **0.2.2-rc.5**，套件版本保留 **0.1.5**。七包声明精确
`engines.dsh=0.2.2-rc.5`，五个运行插件的宿主对等依赖为 `@deepseek-ai/cordis ~4.1.0`。
开发依赖、验收与离线打包均使用目标版本，不使用版本豁免。

`uiWorkspace.openSession()` 不返回导航 Promise；它更新工作区选择，再由
`uiSession.adapter.current` 投影当前会话。启动插件订阅该选择源确认导航，
不再在调用后立即断言；等待有 15 秒上限，卸载、超时和用户跳转均释放订阅与计时器。
`sessions.binding()` 暂无绑定时返回 `undefined`，共享类型同步允许这个值。

实际桌面安装、重启与验收结果见 `audit/desktop-verification.json`。

## 从 0.1.1 到 0.2.1 的历史迁移

本仓库把上游按 **0.1.1-rc.2** 写的实现移植到 **0.2.1-rc.2**。
下面是四处必须改的不兼容点，改法都在对应包的注释里。

1. **`ctx.settingsScope` 在 0.2.1 已不存在** → `dsh-fairy-visual/src/client/scope-shim.ts`
   用宿主路由 `GET/PUT /dsh-fairy/settings?ns=<namespace>` 复刻
   `getSnapshot()/subscribe()/set()` 三个方法，数据落在 `$DSH_HOME/fairy-visual/settings.json`
   与 `$DSH_HOME/fairy-identity/identity.json`（原子写）。
2. **DOM 漂移** → `dom-adapter.ts` 同时接受 `[data-slot="main.conversation"]` 与
   `[data-composer-input]`（0.2.1 的输入是 contenteditable div，不是 textarea）；
   `[data-phase="plain"]` **不能**当成 active，那是 composer 自己的词表。
3. **`sessions.clear()` 不存在** → `dsh-fairy-startup` 降级为「能清就清」，
   否则 0.2.1「任一 entry 失败即整体失败」会让整页白屏。
4. **`sessions.list.getSnapshot().current` 不存在** → 0.1.1 的选中会话在 `sessions.list`
   快照上，0.2.1 搬到了 **`uiSession.current`**（`getSnapshot().key` 才是 SessionId）。
   上游直接读旧字段会得到 `undefined`，于是「切换会话」永远检测不到、
   `activity/lifecycle` 永远停在 `normal/idle`。`session-source.ts` 做了这个转接层
   （懒解析 + 兼容 `getSnapshot()`/`.value`），并把 `uiSession` 加进 `inject`。
