import { commitCloudVoice } from './tts-config.js'

export const isCloudTts = (config) => ['openai', 'siliconflow'].includes(config.protocol)
const fail = (message, code = 'cloud-upload-failed') => Object.assign(new Error(message), { code })

/** 硅基流动注册音色需要原始字节，不能把宿主路径或通用文件 ID 当音色。 */
export async function uploadCloudVoice(saved, { fetchImpl = fetch, signal, timeoutMs = 180_000 } = {}) {
  const config = saved.config
  if (config.protocol !== 'siliconflow' || config.voiceMode !== 'clone') return
  if (!config.model || !config.apiKey || !config.promptText.trim()) throw fail('复刻需要模型、API Key 和准确的参考原文')
  const url = new URL(config.ttsUrl)
  if (!url.pathname.endsWith('/audio/speech')) throw fail('硅基流动合成端点应以 /audio/speech 结尾')
  url.pathname = url.pathname.replace(/\/audio\/speech$/, '/uploads/audio/voice')
  url.search = ''
  const form = new FormData()
  const ext = config.referenceAudio.split('.').at(-1).toLowerCase()
  const types = { wav: 'audio/wav', mp3: 'audio/mpeg', flac: 'audio/flac', ogg: 'audio/ogg', m4a: 'audio/mp4' }
  form.append('file', new Blob([saved.buffer], { type: types[ext] }), config.referenceAudio)
  form.append('model', config.model)
  form.append('customName', `fairy-${config.referenceRevision}`)
  form.append('text', config.promptText)
  const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
  try {
    const response = await fetchImpl(url.href, {
      method: 'POST', headers: { authorization: `Bearer ${config.apiKey}` }, body: form,
      signal: requestSignal,
      redirect: 'error',
    })
    if (!response.ok) throw fail(`创建音色失败（HTTP ${response.status}），原始素材已保存在本机`)
    const value = await response.json()
    if (typeof value?.uri !== 'string') throw fail('云端未返回音色 URI，原始素材已保存在本机')
    await commitCloudVoice(config, value.uri, requestSignal)
  } catch (error) {
    if (error.code) throw error
    throw fail(signal?.aborted ? '上传已取消' : '云端上传失败或超时，原始素材已保存在本机')
  }
}
