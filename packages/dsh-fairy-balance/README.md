# 余额与今日用量

服务端通过目标宿主的 `ctx.credentials.resolve('DEEPSEEK_API_KEY')` 读取公网 API
密钥。解析顺序由宿主负责：已保存的 `refs`、启动环境、项目 `.env`、用户 `.env`。
平台账户的 `records` grant 不等于 API Key。每次查询重新解析，缓存按密钥身份隔离，
轮换、删除和卸载会立即使旧请求和缓存失效；密钥及身份摘要不写入响应或日志。

没有 API 密钥时，使用宿主 `deepseekAccount.getBalance()` 查询已登录账户的钱包，
按币种合计充值余额和赠金，标为「账户余额」；API 密钥存在时仍标为「API 余额」。
账户令牌不经过插件，也不发送到公网 API。卡片中的金额统一显示两位小数，
原始余额和每日费用保留完整精度。

`DSH_FAIRY_CREDENTIALS` 仍支持隔离开发时指定文件，但必须使用目标宿主的
`@deepseek-ai/dsh-credentials-local` 解析器与 `version: 1 / refs:` 格式，损坏文件
明确返回 `credential-error`，不回退读取其他文件。通常应直接配置官方凭据插件的 `path`。

`/balance-meter` 分开返回请求状态和额度可用性。有效的零余额仍显示金额；多币种优先
显示 CNY，没有 CNY 则显示对应币种。401/403、429、5xx、超时、网络错误、缺失凭据
有独立状态，失败原因直接显示，详细说明放在悬浮提示与可访问摘要中。

今日 token 统计所有提供方；费用只计入可识别的 DeepSeek 官方 Flash / Pro 模型。
来源从该消息之前的 `request/context` 事件读取，未知模型或提供方记为未估算，卡片金额
显示「未计价」或「金额（部分）」，摘要说明未计价 token。账户通道的 token
不套用 API 费率。金额是本地估算，不能替代平台账单。

费率核验于 **2026-12-02**，来源为
[DeepSeek 官方价格页](https://api-docs.deepseek.com/quick_start/pricing/)。
Flash 谷价每百万 token 为 0.003 / 0.15 / 0.6 USD，峰价为两倍；
Pro 谷价为 0.022 / 0.66 / 1.98 USD，峰价为两倍。Flash 旧别名按官方当前映射计价。
峰时为工作日 UTC 01–04、06–10，排除中国公共假期；周末调班不变成峰时。
内置 2026 年日历依据
[国办发明电〔2025〕7号](https://www.gov.cn/zhengce/content/202511/content_7047090.htm)。

部署配置遵循 Standard Schema，可在余额插件的 `cordis.yml` 配置中填写：

```yaml
cacheTtlMs: 60000
requestTimeoutMs: 10000
usdToCnyEstimate: 7.2
credentialRef: DEEPSEEK_API_KEY
deepseekProviders: [deepseek]
holidayYears: [2026]
publicHolidayDates: []
```

缓存可取 0–3600000 ms（0 表示每次请求），超时 100–120000 ms，估算汇率
0.01–100。自定义的 DeepSeek 官方直连路由名称应加入 `deepseekProviders`；其他代理
供应商不应加入。更新下一年度时须按国务院公告列出完整放假日期，再将该年份加入
`holidayYears`。未知年度明确停止估价并显示未估算，不能猜测节假日。

本地每日计数存入 `$DSH_HOME/balance-meter-daily.json`，文件权限 `0600`。
历史已估金额保留原值并标注迁移估算，新日清除标记。余额响应完成后重新日切，
请求跨午夜也不会返回昨日计数。活跃会话每 30 秒轮询，闲置每 120 秒；隐藏页面暂停，
`pagehide` 后只有 `pageshow` 才恢复，卸载清除订阅、计时器和请求。
