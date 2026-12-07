# 本地与云端 TTS：语音输出与声音复刻

Fairy 通过独立的 GPT-SoVITS 服务生成语音。插件负责配置、参考音频上传、文本提炼和播放；
设置页可以一键准备引擎的模型、权重与独立 Python 环境。语音输入继续由宿主的 SenseVoice 能力承担。

日常朗读默认推荐 GPT-SoVITS。M3 / 16 GB 上的同条件实测，Qwen 0.6B / MLX 首段中位数
68.12 秒，GPT v2 / CPU 为 3.13 秒；Qwen 本地部署入口、依赖安装与桥接服务已移除。
该结论不外推到 Windows / CUDA，实测素材与边界见 [对比报告](../audit/tts-compare/report.md)。

## 云端 API 与原始音频复刻

设置“服务类型”后，填写完整合成端点、探活端点、API Key、模型和音色：

| 协议 | 合成端点示例 | 音色 |
| --- | --- | --- |
| OpenAI 兼容 TTS | `https://api.openai.com/v1/audio/speech` | 填写预设或已有音色 ID；不包含通用音色注册协议 |
| 硅基流动 | `https://api.siliconflow.cn/v1/audio/speech` | 预设 / 已有音色 ID，或选择“上传原始音频复刻” |

探活通常填写同一服务的 `/v1/models`；成功仅说明鉴权与该端点可访问，模型和音色需用“试听”验证。
模型 ID 按服务商当前支持项填写，插件不保证示例模型仍在上架。OpenAI 兼容网关仍需支持
`model/input/voice/response_format` 请求形状，不同厂商的独立音色注册协议需另行适配。

硅基流动复刻操作：

1. 填写云端连接、模型、API Key，选择“上传原始音频复刻”。
2. 填写参考文件的准确原文，选择原始音频（≤24 MB，格式和时长还须满足模型要求）。
3. 宿主保存原始字节，然后以 multipart 向同一服务的 `/v1/uploads/audio/voice` 提交
   `file/model/customName/text`；不重新编码、不传本机路径。
4. 只有返回合法 `speech:…` URI 后才显示“已创建云端复刻音色”。后续每段合成复用该 URI。
5. 修改服务连接、API Key、模型、参考文件或原文后旧绑定失效，需重新上传；失败保留本地原件。

上传动作会将音频和原文提交给所选服务商。云端请求由宿主执行，API Key 不发回浏览器，
切换合成主机时不会自动复用旧主机密钥；请填写新密钥。保存、探活、上传与试听均使用当前表单配置，
上传和试听可取消。取消后不绑定迟到的上传结果；云端已经创建的资源可能仍需在厂商侧管理。

云端默认 WAV，按容器解码。PCM 使用 16-bit 小端单声道；OpenAI 协议固定 24 kHz，
硅基流动可配置 8000 / 16000 / 24000 / 32000 / 44100 Hz。
当前一份生效参考配置，没有实现远端音色列表或删除。
协议依据与设计细节见 [TTS-CLOUD.md](TTS-CLOUD.md)。

## 复刻是怎么做的

GPT-SoVITS 支持两种路径：

- **零样本复刻**：加载预训练权重，输入一段参考音频及其准确转写文字，直接合成新文本。
  不需要为每个声音训练模型。常见版本要求参考音频 3–10 秒，建议先用 4–8 秒的单人干净独白；
  具体限制以所选版本为准。
- **少样本微调**：整理更多同一说话人的音频，切片、转写和校对后微调相应模型，再加载权重推理。
  官方展示了约一分钟素材的微调能力，但这不是音质保证，训练效果仍取决于素材和版本。

概念上，参考音频提供音色及部分韵律信息，参考文字建立声音与文字的对应关系；
目标文字经语言处理后由 GPT 生成语义表示，再由所选版本的声学模型与解码器生成波形。
参考文字要对应音频原文，不能填“冷淡女声”之类的声音描述。

Fairy 当前接入的是零样本推理，不负责训练、自动转写参考素材或切换 GPT/SoVITS 权重。
上传参考音频后，填写它实际说出的文字并保存，即可通过“试听”验证新文本的输出。

官方依据：

- [GPT-SoVITS 项目与版本说明](https://github.com/RVC-Boss/GPT-SoVITS)
- [api_v2.py 的请求字段与权重切换接口](https://github.com/RVC-Boss/GPT-SoVITS/blob/main/api_v2.py)

## 实际调用链

```text
会话回答 → 提炼可朗读文本 → 分段
        → POST /fairy-voice/tts
        → 宿主 POST http://127.0.0.1:9880/tts
        → 流式音频回传 → 浏览器播放
```

宿主发送的请求形状：

```json
{
  "text": "检测完成。主人，Fairy 在线。",
  "text_lang": "zh",
  "ref_audio_path": "/绝对路径/fairy_ref.wav",
  "prompt_text": "参考音频实际说出的文字",
  "prompt_lang": "zh",
  "text_split_method": "cut5",
  "batch_size": 1,
  "media_type": "raw",
  "streaming_mode": 1,
  "fragment_interval": 0.14,
  "parallel_infer": false
}
```

`ref_audio_path` 是 **GPT-SoVITS 进程可读取的文件路径**。默认使用
`$DSH_HOME/fairy-voice/runtime/reference/` 下上传的音频。
引擎与宿主在同一机器时可直接读取；放在容器或远程机器时，需要让该路径在引擎侧可见，
例如挂载相同路径。仅修改合成 URL 不会自动上传音频到远程引擎。

`streaming_mode: 1` 使用所选引擎版本的音频分块能力。Fairy 当前先取得完整可朗读文本再分段，
不代表已经支持模型文字输入流式化或全双工语音对话。上游新增的流式选项需要按版本另行适配。

## 配置和启动

在“Fairy 控制台 → 语音服务 → 本地部署”点击 **一键部署**，安装 GPT-SoVITS。
完成后显示“已部署”，点击 **启动服务** 才加载模型并自动对接。运行时主按钮变为
**停止服务**，停止后显示“已停止”；环境与模型保留，再次启动无需重新部署。
部署中主按钮禁用为“正在部署”，可用次级按钮取消；启动和停止过程中同样禁用主按钮。
支持 macOS 与 Windows x64，Linux 也保留同一部署入口：

| 设备 | GPT-SoVITS v2 |
| --- | --- |
| Apple Silicon Mac | PyTorch CPU |
| Intel Mac | PyTorch CPU 2.2.2 |
| Windows x64 / Linux x64 | 检测到 NVIDIA 时安装 CUDA 12.6 wheel，否则 CPU |
| Windows ARM / AMD GPU | Windows ARM 不支持自动部署；AMD 使用 CPU，未接 ROCm |

Windows 环境使用 `.venv/Scripts/python.exe`；没有 uv 时下载 Windows zip 并解压，
停止服务通过 `taskkill /T /F` 清理父子进程。无需 WSL，Python 仍统一由 uv 管理。
NVIDIA 路径要求显卡与驱动兼容 CUDA 12.6，安装或启动失败会显示日志；
这不等于任何 NVIDIA 设备都有实时性能保证。

GPT-SoVITS 部署步骤：

1. 准备 `uv`（系统没有时下载到托管目录），安装独立 Python 3.11。
2. 下载固定上游提交 `6d51ffceafbf240145619af4c92408a6e54b7924` 与对应推理依赖。
3. 下载固定版本的 v2 GPT/SoVITS 权重、中文 BERT/HuBERT、G2PW、语言识别模型，
   并准备 FFmpeg 和英文词典。
4. 在 Mac 或无 NVIDIA 设备上使用 CPU，NVIDIA 设备使用 CUDA；选择空闲端口，模型加载完成且 `/tts` 接口注册后，
   自动保存合成/探活 URL、32 kHz 采样率并清除旧 API Key。参考音频和文字保留。
5. 上传参考音频及其准确文字，用“试听”验证真实合成。

首次部署需要联网下载数 GB 资源，界面显示当前阶段和最近日志。托管 API 仅监听 `127.0.0.1`，
不提供训练 WebUI，GPT 固定使用 v2；其他 GPT 权重版本不在此次自动部署范围内。

模型与环境在 `$DSH_HOME/fairy-voice/runtime/gpt-sovits/<提交号>/`，
完整阶段日志写入引擎上一级 `deploy.log`。按钮支持取消、停止及重试，已下载资源保留，
再次启动会复用已安装环境。插件卸载或宿主关闭会结束它启动的进程；正常重启宿主会恢复此前
启用的托管引擎并更新端口。主动“停止服务”后不自动恢复；改用远程端点后也不覆盖该配置。
多个宿主共用同一个 `DSH_HOME` 时由部署锁防止重复安装/启动。
托管引擎建立独立 IPC 退出守护：宿主被强杀或崩溃后，守护清理该次启动的进程树；
POSIX 使用进程组，Windows 使用 `taskkill /T /F`。只处理插件托管进程，手动部署与远程服务不纳入清理。
网络或编译依赖失败会显示原因，不会提前将配置指向尚未启动的服务。
点击启动后自动保存 GPT 协议、端点和采样率。
参考音频、原文保留，设置页显示当前生效连接。快速重启的端口变化也会同步到输入框。
PyTorch 整段合成已经进入计算时，断开播放不保证立即中断该段计算；
停止整个托管服务会结束它的模型进程。

正文提炼会保留短行内文件名、路径、日期和常见单位，例如 `config.json`、`D:\Fairy\config.json`、
`km/h`；网址、命令、算式和超过 100 字的行内代码仍跳过。围栏代码、表格与图片仍不朗读。
这项规则只改朗读文本，合成、取消和播放流程沿用现有实现。

如果试听提示参考音频未上传或丢失，请重新上传原始录音并填写逐字对应的参考原文。
引擎安装完成不等于已配置音色；默认文件名 `fairy_ref.wav` 只是配置占位，不随插件分发音频。
本机合成会在请求前检查文件，上传后可立即试听，无需为素材上传重启引擎。

手动部署仍可用：

引擎在独立目录安装，Python 环境使用 `uv` 管理，按固定的 GPT-SoVITS 版本安装对应依赖和权重。
准备好该目录的 `.venv` 后，在引擎仓库根目录启动：

```bash
uv run --no-project --python .venv/bin/python api_v2.py \
  -a 127.0.0.1 -p 9880 \
  -c GPT_SoVITS/configs/tts_infer.yaml
```

在“Fairy 控制台 → 语音服务”设置；一键部署完成后手动启动，服务就绪才自动对接本机引擎，无需填写地址或密钥。
手动部署的地址位于默认折叠的“高级设置”；云端端点和密钥位于“连接与鉴权”，格式和采样率位于“高级参数”：

| 字段 | 值或用途 |
| --- | --- |
| 合成端点 | `http://127.0.0.1:9880/tts` |
| 探活端点 | `http://127.0.0.1:9880/docs` |
| API Key | 仅云端显示，按服务商要求填写 |
| 参考音频提示文本 | 参考音频实际说出的文字 |
| 上传参考音频 | ≤24 MB，支持 wav/mp3/flac/ogg/m4a 的基础格式结构检查 |
| 保存 / 检测服务 / 试听 | 保存配置、检查本地引擎、实际请求合成并播放；云端显示“测试连接” |

参考文字读取顺序：设置的 `promptText` → `runtime/reference/fairy_ref.txt` → 历史固定提示语。
使用新参考音频时应同步填写准确文字，避免落到不匹配的历史提示语。
当前仅保存一份生效的参考配置，不提供多音色库。
本地 / 云端与服务商切换会保留各自连接草稿，三个菜单切换也保留未保存输入。
搜索可定位当前可用字段并展开其所在折叠区；字段错误显示在控件下方，修正后消失。
选择文件后出现“原始参考音频”播放器，仅播放本机原件；“试听”会实际请求合成新文本。

## 音频格式和采样率

请求默认返回 **16-bit 小端、单声道裸 PCM**。它没有采样率头信息，所以必须把引擎实际输出
采样率写入配置 `rawSampleRate` 或环境变量 `DSH_FAIRY_TTS_SAMPLE_RATE`。
默认 GPT 为 32000，允许 8000–192000；不同版本可能输出其他采样率，不能一律按 32 kHz 播放。
宿主通过 `X-Fairy-Sample-Rate` 传给播放器。

兼容端点返回完整 WAV 时，播放器按容器头识别并使用 `decodeAudioData` 解码；
不能将 WAV 头当成裸 PCM 播放。这条格式兼容与其他引擎协议无关。

## 配置保存与兼容

- URL 的环境默认值为 `DSH_FAIRY_TTS_URL`、`DSH_FAIRY_DOCS_URL`；设置文件优先。
- API Key 默认值可用 `DSH_FAIRY_TTS_APIKEY`。密钥只写不读，读取接口仅返回掩码和设置状态；
  同主机留空保存保持原值，清除需使用“清除 API Key”；切换合成主机时清除旧密钥。
- 配置在 `$DSH_HOME/fairy-voice/tts-config.json`，目录 `0700`、文件 `0600`，
  读改写串行化；损坏文件明确报错，不会当默认值覆盖。
- 已移除 yovoice 的协议、模型/音色目录请求与界面选项。读取旧 `protocol: "yovoice"` 文件时，
  保留参考音频及文字，重置端点到当前 GPT-SoVITS 环境默认值，清除旧密钥，并重置 PCM 采样率；
  下一次保存写入新配置。旧环境变量若仍指向 `/v1/*`，需自行改为 GPT-SoVITS 端点。
- `/fairy-voice/engine` 保留兼容响应 `supported: false` 和空目录，不再请求外部引擎。
- `ttsTimeoutMs` 默认 180000，`statusTimeoutMs` 默认 3000，
  `voiceBriefTimeoutMs` 默认 6500；部署配置继续使用 Standard Schema 校验。

## 验证边界

`GET /docs` 返回 2xx 只说明端点可访问，不能证明权重已可用或合成成功；以“试听”的结果为准。
状态探活每 30 秒刷新，隐藏页暂停，保存和上传会使缓存失效。

仓库的假服务仅验证接口、鉴权、音频传输与播放器：

```bash
node tools/mock-tts.mjs --port=9881
node tools/cdp/tts-auth-check.mjs http://127.0.0.1:3400 http://127.0.0.1:9881/__auth
node tools/cdp/deployment-check.mjs
```

`deployment-check` 用真实 Chromium、React 宿主夹具和替代引擎进程，覆盖按钮、进度、
自动填写、探活、停止和复用，不证明真实模型已安装。真实安装与启动可在隔离的 `DSH_HOME`
中运行 `node tools/gpt-sovits-check.mjs`（实际下载模型，验完停止服务）。
加上两个参数 `<参考音频路径> "<参考音频原文>"` 会继续验证真实 WAV 和 Fairy 流式 PCM，
并在音频旁写出 `.generated.wav` / `.generated.pcm`。仅在测试用的 `DSH_HOME` 中运行，
因为这会更新测试实例的生效参考音频。

Windows 命令与进程清理的自动测试通过不等于 Windows 实机合成验收，状态以验收记录为准。

2026-12-03 已在本机 Apple Silicon 上完成真实安装、v2 CPU 权重加载、自动对接、
真实 WAV 合成及 `/fairy-voice/tts` 流式 PCM 验证。
完整边界见本页「验证边界」与 [验收现状](VERIFICATION.md)；原始记录由 `node tools/verify-audit.mjs`
重跑生成，落在 `audit/` 下，不入库。

真实音色相似度、中文多音字、长文本稳定性、首声等待、内存占用和 Mac 推理表现，
需要使用真实权重及参考素材验收，假服务不能提供这些结论。

## 其他模型候选

| 候选 | 更适合的需求 | 接入边界 |
| --- | --- | --- |
| [Qwen3-TTS Base 0.6B / 1.7B](https://github.com/QwenLM/Qwen3-TTS) | 参考音频复刻；可先评估较小的 0.6B | Base 支持复刻，CustomVoice 是预设音色，VoiceDesign 是文字设计声音，三者不能混为一谈 |
| [MLX Audio](https://github.com/Blaizzy/mlx-audio) 中的 Qwen3-TTS 实现 | Apple Silicon 本机实验 | 已移除自动部署与 PCM 桥接；第三方适配 |
| [CosyVoice3](https://github.com/FunAudioLLM/CosyVoice) | 中文语音、零样本复刻与流式对话方向 | 需独立部署与适配，当前按钮仅部署 GPT-SoVITS |

Qwen 与 GPT 已在本机做同条件速度与客观音色相似度对比；尚未人工盲听、实测 CosyVoice3 或 Windows。
当前本机日常朗读使用 GPT；历史 Qwen 配置读取时回落到 GPT 默认端点，清除旧密钥与采样率，
保留参考音频和原文。已有 Qwen 模型目录不自动删除，也不再自动启动。
