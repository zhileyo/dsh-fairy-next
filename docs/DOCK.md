# 浏览器 Dock 运行约定

代理 `packages/dsh-fairy-dock/proxy.cjs` 与宿主插件使用同一个 `DSH_HOME`。
一个 home 只允许一个代理运行；重复启动会拒绝执行，不会清除当前截图。
代理退出会释放自己的锁与运行文件。`commands/` 中每条命令使用独立文件，
代理按顺序消费，不再使用会覆盖上一条命令的单文件邮箱；旧邮箱仅用于兼容旧调用方。

目标宿主 0.2.1-rc.2 的 MCP 请求不传递会话标识。宿主插件通过公开
`tools/execute` 管道读取 `execution.agent.id`，在调用浏览器工具前写入带代理
实例标识的归属文件。浏览器工具名沿用宿主的 `mcp__<server>__browser_*`。
Dock 从 `uiSession.adapter.current` 读取当前会话，只显示属于当前会话的画面；
其他会话不能关闭或接管已有浏览器。尚无工具归属的画面不会显示。
独立使用代理而不经过宿主工具管道时，可显式提供 `DSH_SESSION_ID`；
该变量是本插件的可选输入，不是宿主自动注入的字段。

自动化与接管共用同一个 `--user-data-dir`。未传参数时，代理会同时给自动化
和接管指定 `$DSH_HOME/playwright-profile`。空格与等号两种参数形式均支持。
`--isolated`、CDP、扩展连接和非 Chrome 模式不提供共享登录态接管。

接管会预检 Chrome 可执行文件，关闭自动化成功后再启动外部浏览器。
默认位置为 macOS 的 Google Chrome 应用、Windows 的 Program Files 下
Google Chrome、Linux 的 `/usr/bin/google-chrome`。自定义安装可用
`DSH_FAIRY_BROWSER_EXECUTABLE` 指定完整可执行文件路径；代理直接启动程序，
不经 shell。预检失败保留自动化浏览器；启动失败尝试恢复原页面并显示错误。
Windows 自动化通过 Node 启动 Playwright 包声明的 CLI，避免执行 `.cmd` 的平台差异。

最小化时控制栏保持可见。截图失败会显示重试入口，控制请求失败会显示错误。
SSE 正常但状态请求失败时也会安排退避重试，页面隐藏或插件卸载时清理请求和计时器。
冻结旧前端的灰度回退仍保留历史行为，本轮这些修复针对现代默认实现。

宿主的 `webServer` 不自带统一鉴权。四条 `/browser-dock/*` 路由注入官方
`connection`，调用 `requestRejection()` 检查 Host、Origin 与浏览器 Cookie；
未登录 401、跨来源 403。控制命令还需要当前启动的控制 token 及会话归属。

`cordis.yml` 的 `dsh-fairy-dock` 配置支持 `controlTimeoutMs`（10000）、
`internalTimeoutMs`（12000）、`commandRescanMs`（5000）、`pollIntervalMs`（800）、
`profile`（web）、`playwrightCommand` 与 `browserExecutable`（空字符串表示自动选择）。
所有时间单位为毫秒。宿主把有效配置写入私有 `browser-dock/deployment.json`，
代理启动时读取；修改代理参数后重启代理。命令行显式参数优先。
代理只支持 stdio，`--port` 与 `--port=...` 会在启动子进程前拒绝。
