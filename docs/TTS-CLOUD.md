# TTS 云端 API 接入

目标：本地默认推荐 GPT-SoVITS，保留 Qwen 作为备选；云端服务经宿主代理调用，
密钥不进入浏览器请求云厂商的链路。沿用 `/fairy-voice/*` 路由与现有播放器，不增加安装包。

## 首批协议

| 类型 | 合成请求 | 参考素材 |
| --- | --- | --- |
| 本地 GPT / Qwen | 保留已有参数与 PCM | 本机路径 |
| OpenAI 兼容 TTS | `model`、`input`、`voice`、`response_format` | 预设或已有音色 ID；该协议本身不定义通用音色上传 |
| 硅基流动 | `/v1/audio/speech`，同上 | 原始文件经 `/v1/uploads/audio/voice` 上传，使用返回的音色 URI |

其他厂商的音色注册协议需要单独适配，不能将修改端点视为已经兼容。
模型名称由用户配置，不以文档里的示例名保证当前上架状态。

## 云端复刻流程

1. 配置云端服务、API Key、模型，并选择参考音频复刻。
2. 选择原始音频并填写准确原文；上传动作先保存当前连接配置。
3. 宿主保存原始文件，再用 `multipart/form-data` 提交 `file`、`model`、
   `customName`、`text`；不重编码，不把本机路径发给云端。
4. 只有获得合法的 `uri` 才记录云端音色绑定；后续合成使用该 URI，不重复上传每段录音。
5. API Key、服务地址、模型、参考文件内容或原文变化后，旧绑定不可复用。
   上传失败保留本地原始素材并明确报错，不显示已创建云端音色。

普通云端 TTS 可直接填写预设或已有音色 ID，无需上传素材。
复制音色不等于上传到通用文件库；首批实现不将文件 ID 当作音色 ID。

## 实现与验证范围

- 配置扩展协议、模型、音色、复刻模式、输出格式及云端绑定；旧配置保持兼容。
- 传输层按协议生成请求；参考上传在宿主执行，保留取消、超时和错误状态。
- 默认采用有容器头的音频格式避免采样率误判；PCM 按协议与实际配置处理。
- 设置页沿用既有布局，区分本地部署和云端 API；GPT 标注默认推荐，Qwen 标注备选。
- 使用真实 Chromium 验证配置、文件上传、创建音色与试听；协议夹具检查原始字节、
  鉴权、绑定失效和失败重试。没有用户提供的云端凭据时，不宣称付费 API 已实测。
- 不新增第三方 Node 运行依赖；重建五个前端包，验证七包离线安装。

## 官方依据

- [硅基流动语音合成指南](https://api-docs.siliconflow.cn/docs/userguide/capabilities/text-to-speech)
  明确给出 `files={"file": ...}`、上传返回 `uri`、合成使用 `voice`，以及动态参考音频方案。
- [参考音频上传](https://docs.siliconflow.com/cn/api-reference/audio/upload-voice)
- [语音合成请求](https://docs.siliconflow.com/cn/api-reference/audio/create-speech)
- [OpenAI Audio API](https://platform.openai.com/docs/api-reference/audio/createSpeech)

读取日期：2026-12-03。中文站和国际站地址不同，实际请求使用用户配置的端点。
