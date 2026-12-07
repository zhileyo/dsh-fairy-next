/**
 * Persisted TTS connection settings for the Fairy voice bridge.
 *
 * Environment variables stay the fallback so an existing deployment that only
 * sets `DSH_FAIRY_TTS_URL` keeps working; the UI writes this file instead.
 */
import { readFile, stat, chmod } from 'node:fs/promises'
import { existsSync, readFileSync as readFileSyncSync, chmodSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { serializeFile, writePrivateFile, writePrivateJson } from './private-store.js'

const dshHome = () => process.env.DSH_HOME || join(homedir(), '.dsh')
export const ttsConfigPath = () => join(dshHome(), 'fairy-voice', 'tts-config.json')
export const referenceDir = () => join(dshHome(), 'fairy-voice', 'runtime', 'reference')

const MAX_PROMPT_LENGTH = 4_000
const MAX_API_KEY_LENGTH = 512
const MAX_AUDIO_BYTES = 24 * 1024 * 1024

export const envDefaults = () => ({
  protocol: 'gpt-sovits',
  ttsUrl: process.env.DSH_FAIRY_TTS_URL || 'http://127.0.0.1:9880/tts',
  docsUrl: process.env.DSH_FAIRY_DOCS_URL || 'http://127.0.0.1:9880/docs',
  referenceAudio: 'fairy_ref.wav',
  promptText: '',
  apiKey: process.env.DSH_FAIRY_TTS_APIKEY || '',
  rawSampleRate: Number(process.env.DSH_FAIRY_TTS_SAMPLE_RATE || 32000),
})

const invalidConfig = (field) => Object.assign(new Error(`tts-config-invalid: ${field}`), { code: 'tts-config-invalid' })
const sanitizeUrl = (value, fallback) => {
  if (value === undefined) value = fallback
  if (typeof value !== 'string' || !value.trim()) throw invalidConfig('URL')
  const text = value.trim()
  try {
    const url = new URL(text)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw invalidConfig('URL')
    return text
  } catch {
    throw invalidConfig('URL')
  }
}
/** 链路本地/云元数据地址不是任何 TTS 的合法目标，临时覆盖先挡掉最高价值的 SSRF 落点。 */
const mappedIpv4 = (host) => {
  const match = host.match(/^::ffff:(.+)$/)
  if (!match) return ''
  const tail = match[1]
  if (tail.includes('.')) return tail
  // URL 会把 IPv4-mapped 地址规范化成两段十六进制，这里还原成点分十进制再判断。
  const parts = tail.split(':')
  if (parts.length !== 2) return ''
  const value = (parseInt(parts[0], 16) << 16) + parseInt(parts[1], 16)
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join('.')
}
const isLinkLocal = (url) => {
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  const address = mappedIpv4(host) || host
  if (address.startsWith('169.254.')) return true
  if (address === 'fd00:ec2::254') return true
  // fe80::/10
  return /^fe[89ab][0-9a-f]:/.test(host)
}

const sanitizeAudioName = (value, fallback) => {
  if (value === undefined) value = fallback
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || basename(name) !== name || !/^[\w.\- ]+\.(wav|mp3|flac|ogg|m4a)$/i.test(name)) throw invalidConfig('referenceAudio')
  return name
}

/** Only known keys survive a write, so the file can never grow arbitrary fields. */
export const normalizeTtsConfig = (raw, { migrateStored = false } = {}) => {
  const defaults = envDefaults()
  if (raw != null && (typeof raw !== 'object' || Array.isArray(raw))) throw invalidConfig('object')
  // 旧引擎的端点和密钥不能转发给替换后的服务；只在读历史文件时迁移。
  const source = migrateStored && ['yovoice', 'qwen3-tts'].includes(raw?.protocol)
    ? { ...raw, protocol: 'gpt-sovits', ttsUrl: defaults.ttsUrl, docsUrl: defaults.docsUrl, apiKey: '', rawSampleRate: defaults.rawSampleRate, voiceMode: 'preset', model: '', voice: '', cloudBinding: null }
    : raw ?? {}
  const text = (key, fallback, max) => {
    const value = source[key] === undefined ? fallback : source[key]
    if (typeof value !== 'string' || value.length > max || /[\0]/.test(value)) throw invalidConfig(key)
    return value
  }
  const promptText = text('promptText', defaults.promptText, MAX_PROMPT_LENGTH)
  const apiKey = text('apiKey', defaults.apiKey, MAX_API_KEY_LENGTH).trim()
  if (/[\r\n]/.test(apiKey)) throw invalidConfig('apiKey')
  const protocol = source.protocol === undefined ? defaults.protocol : source.protocol
  if (!['gpt-sovits', 'openai', 'siliconflow'].includes(protocol)) throw invalidConfig('protocol')
  const voiceMode = source.voiceMode ?? 'preset'
  if (!['preset', 'clone'].includes(voiceMode) || (protocol === 'openai' && voiceMode === 'clone')) throw invalidConfig('voiceMode')
  const responseFormat = source.responseFormat ?? 'wav'
  if (!['wav', 'pcm'].includes(responseFormat)) throw invalidConfig('responseFormat')
  const rawSampleRate = source.rawSampleRate === undefined ? defaults.rawSampleRate : source.rawSampleRate
  if (!Number.isInteger(rawSampleRate) || rawSampleRate < 8000 || rawSampleRate > 192000) throw invalidConfig('rawSampleRate')
  return {
    protocol,
    ttsUrl: sanitizeUrl(source.ttsUrl, defaults.ttsUrl),
    docsUrl: sanitizeUrl(source.docsUrl, defaults.docsUrl),
    referenceAudio: sanitizeAudioName(source.referenceAudio, defaults.referenceAudio),
    promptText,
    apiKey,
    rawSampleRate,
    model: text('model', '', 200).trim(),
    voice: text('voice', '', 500).trim(),
    voiceMode,
    responseFormat,
    referenceRevision: text('referenceRevision', '', 100),
    cloudBinding: source.cloudBinding && typeof source.cloudBinding.uri === 'string' && /^speech:[^\s]{1,490}$/.test(source.cloudBinding.uri) && /^[a-f0-9]{64}$/.test(source.cloudBinding.fingerprint)
      ? { uri: source.cloudBinding.uri, fingerprint: source.cloudBinding.fingerprint } : null,
  }
}

// 文件修订号防止同名素材替换后继续使用旧音色；密钥只参与摘要，不暴露给客户端。
export const cloudFingerprint = (config) => createHash('sha256').update(JSON.stringify([
  config.protocol, config.ttsUrl, config.apiKey, config.model, config.referenceAudio,
  config.referenceRevision, config.promptText, config.voiceMode,
])).digest('hex')
export const boundCloudVoice = (config) => config.cloudBinding?.fingerprint === cloudFingerprint(config) ? config.cloudBinding.uri : ''
export const commitCloudVoice = (snapshot, uri, signal) => serializeFile(ttsConfigPath(), async () => {
  if (signal?.aborted) throw Object.assign(new Error(signal.reason?.name === 'TimeoutError' ? '云端上传超时' : '上传已取消'), { code: signal.reason?.name === 'TimeoutError' ? 'cloud-upload-failed' : 'client-aborted' })
  const current = await readTtsConfig()
  if (cloudFingerprint(current) !== cloudFingerprint(snapshot)) throw Object.assign(new Error('上传期间配置已变化，请重新上传'), { code: 'cloud-config-changed' })
  if (!/^speech:[^\s]{1,490}$/.test(uri)) throw Object.assign(new Error('云端未返回合法音色 URI'), { code: 'cloud-upload-failed' })
  await writePrivateJson(ttsConfigPath(), { ...current, cloudBinding: { uri, fingerprint: cloudFingerprint(current) } })
})

export const readTtsConfigSync = () => {
  try {
    const value = normalizeTtsConfig(JSON.parse(readFileSyncSync(ttsConfigPath(), 'utf8')), { migrateStored: true })
    chmodSync(ttsConfigPath(), 0o600)
    return value
  } catch (error) {
    if (error.code === 'ENOENT') return normalizeTtsConfig(envDefaults())
    throw invalidConfig('stored file')
  }
}

export const readTtsConfig = async () => {
  try {
    const value = normalizeTtsConfig(JSON.parse(await readFile(ttsConfigPath(), 'utf8')), { migrateStored: true })
    await chmod(ttsConfigPath(), 0o600)
    return value
  } catch (error) {
    if (error.code === 'ENOENT') return normalizeTtsConfig(envDefaults())
    throw invalidConfig('stored file')
  }
}

export const mergeTtsConfig = (current, patch) => {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw invalidConfig('patch')
  const source = patch && typeof patch === 'object' ? { ...patch } : {}
  /* The UI never receives the stored key back, so an empty field means "keep
   * what is saved" rather than "erase it"; clearing needs an explicit flag. */
  if (source.clearApiKey === true) source.apiKey = ''
  else if (typeof source.apiKey !== 'string' || !source.apiKey.trim()) delete source.apiKey
  delete source.clearApiKey
  delete source.cloudBinding
  delete source.referenceRevision
  // 切换服务商时不能把上一家的密钥自动发给新主机；显式填写的新密钥仍可保存。
  if (!source.apiKey && source.ttsUrl && new URL(sanitizeUrl(source.ttsUrl)).origin !== new URL(current.ttsUrl).origin) source.apiKey = ''
  const next = normalizeTtsConfig({ ...current, ...source })
  if (cloudFingerprint(next) !== cloudFingerprint(current)) next.cloudBinding = null
  return next
}
// 临时测试只能覆盖连接字段，素材路径和绑定仍由宿主可信存储提供。
export const previewTtsConfig = (patch) => {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw invalidConfig('patch')
  const allowed = ['protocol', 'ttsUrl', 'docsUrl', 'promptText', 'apiKey', 'model', 'voice', 'voiceMode', 'responseFormat', 'rawSampleRate']
  const source = Object.fromEntries(allowed.filter((key) => Object.hasOwn(patch, key)).map((key) => [key, patch[key]]))
  // 未保存的目标只挡链路本地/元数据地址；回环与公网仍可测试，不影响「先测后存」。
  for (const key of ['ttsUrl', 'docsUrl']) {
    if (source[key] === undefined) continue
    if (isLinkLocal(new URL(sanitizeUrl(source[key])))) throw invalidConfig(key)
  }
  const current = readTtsConfigSync()
  // 探活地址同样携带鉴权，跨源测试不能复用原来保存的密钥。
  if (!source.apiKey?.trim() && source.docsUrl && new URL(sanitizeUrl(source.docsUrl)).origin !== new URL(current.docsUrl).origin) source.apiKey = ''
  const next = mergeTtsConfig(current, source)
  if (source.apiKey === '') next.apiKey = ''
  return next
}
const writeTtsConfigUnlocked = async (patch) => {
  const next = mergeTtsConfig(await readTtsConfig(), patch)
  const path = ttsConfigPath()
  await writePrivateJson(path, next)
  return next
}
export const writeTtsConfig = (patch) => serializeFile(ttsConfigPath(), () => writeTtsConfigUnlocked(patch))

const decodeAudio = (value) => {
  if (typeof value !== 'string' || !value) throw Object.assign(new Error('missing audio'), { code: 'reference-audio-missing' })
  const payload = value.startsWith('data:') ? value.slice(value.indexOf(',') + 1) : value
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(payload)) throw Object.assign(new Error('invalid audio encoding'), { code: 'reference-audio-invalid' })
  const buffer = Buffer.from(payload, 'base64')
  if (!buffer.length) throw Object.assign(new Error('empty audio'), { code: 'reference-audio-missing' })
  if (buffer.length > MAX_AUDIO_BYTES) throw Object.assign(new Error('audio too large'), { code: 'reference-audio-too-large' })
  return buffer
}

/** Persist an uploaded reference clip and (optionally) its transcript. */
export function validateReferenceAudio(buffer, name) {
  const ext = name.split('.').at(-1).toLowerCase()
  let valid = false
  if (ext === 'wav') {
    valid = buffer.length >= 44 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE' && buffer.readUInt32LE(4) + 8 <= buffer.length
    let format, dataBytes
    for (let offset = 12; valid && offset + 8 <= buffer.length;) {
      const tag = buffer.toString('ascii', offset, offset + 4), size = buffer.readUInt32LE(offset + 4)
      if (offset + 8 + size > buffer.length) { valid = false; break }
      if (tag === 'fmt ' && size >= 16) format = { channels: buffer.readUInt16LE(offset + 10), rate: buffer.readUInt32LE(offset + 12), bytesPerSecond: buffer.readUInt32LE(offset + 16) }
      if (tag === 'data') dataBytes = size
      offset += 8 + size + (size % 2)
    }
    valid = valid && format?.channels > 0 && format.rate > 0 && format.bytesPerSecond > 0 && dataBytes > 0
  } else if (ext === 'mp3') valid = buffer.length > 10 && (buffer.toString('ascii', 0, 3) === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0))
  else if (ext === 'flac') valid = buffer.length >= 42 && buffer.toString('ascii', 0, 4) === 'fLaC'
  else if (ext === 'ogg') valid = buffer.length >= 28 && buffer.toString('ascii', 0, 4) === 'OggS'
  else if (ext === 'm4a') valid = buffer.length >= 16 && buffer.toString('ascii', 4, 8) === 'ftyp'
  if (!valid) throw Object.assign(new Error('invalid reference audio'), { code: 'reference-audio-invalid' })
}
export const saveReferenceAudio = ({ audioBase64, filename, promptText } = {}) => serializeFile(ttsConfigPath(), async () => {
  const buffer = decodeAudio(audioBase64)
  const name = sanitizeAudioName(filename, 'fairy_ref.wav')
  validateReferenceAudio(buffer, name)
  const current = await readTtsConfig()
  normalizeTtsConfig({ ...current, ...(promptText === undefined ? {} : { promptText }) })
  const target = join(referenceDir(), name)
  await writePrivateFile(target, buffer)
  const config = await writeTtsConfigUnlocked({
    referenceAudio: name,
    ...(typeof promptText === 'string' ? { promptText } : {}),
  })
  config.referenceRevision = randomUUID()
  config.cloudBinding = null
  await writePrivateJson(ttsConfigPath(), config)
  return { config, file: target, bytes: buffer.length, buffer }
})

export const referenceAudioPath = (config) => join(referenceDir(), config?.referenceAudio || 'fairy_ref.wav')

/** 引擎会先发送流式响应头再报素材缺失；本机路径在请求前检查，才能返回可操作的错误。 */
export const assertLocalReferenceAudio = (config) => {
  if (!['gpt-sovits', 'qwen3-tts'].includes(config.protocol)) return
  const host = new URL(config.ttsUrl).hostname
  // 跨机引擎的路径可来自共享目录，宿主不能以本机 stat 判定远端文件不存在。
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return
  const file = config.referenceAudioPath || referenceAudioPath(config)
  try {
    const info = statSync(file)
    if (info.isFile() && info.size > 0) return
  } catch {}
  throw Object.assign(new Error('参考音频不存在或无法读取，请重新上传参考音频，并填写准确原文。'), { code: 'reference-audio-unavailable' })
}

export const referencePromptPath = () => join(referenceDir(), 'fairy_ref.txt')

const REFERENCE_PROMPT_FALLBACK = '根据用户协议，我无权回复该问题。主人将在合适的时间与合适的场合获知答案。'

export const referencePromptText = (config) => {
  const inline = typeof config?.promptText === 'string' ? config.promptText.trim() : ''
  if (inline) return inline
  try {
    const text = readFileSyncSync(referencePromptPath(), 'utf8').trim()
    if (text) return text
  } catch {
    /* fall through to the fixed default */
  }
  return REFERENCE_PROMPT_FALLBACK
}

export const describeTtsConfig = async () => {
  const config = await readTtsConfig()
  const file = referenceAudioPath(config)
  let reference = { file, present: false, bytes: 0 }
  try {
    const info = await stat(file)
    reference = { file, present: info.isFile(), bytes: info.size }
  } catch {
    /* missing file is a normal state */
  }
  const { apiKey, cloudBinding, referenceRevision, ...rest } = config
  return {
    ...rest,
    cloudVoice: boundCloudVoice(config),
    apiKey: '',
    apiKeySet: Boolean(apiKey),
    apiKeyMask: apiKey ? (apiKey.length <= 8 ? '••••••••' : `••••••••${apiKey.slice(-4)}`) : '',
    apiKeySource: apiKey && process.env.DSH_FAIRY_TTS_APIKEY && apiKey === process.env.DSH_FAIRY_TTS_APIKEY ? 'env' : apiKey ? 'file' : 'none',
    referencePath: reference.file,
    referencePresent: reference.present,
    referenceBytes: reference.bytes,
    referenceDir: referenceDir(),
    configPath: ttsConfigPath(),
    env: {
      ttsUrl: process.env.DSH_FAIRY_TTS_URL ?? null,
      docsUrl: process.env.DSH_FAIRY_DOCS_URL ?? null,
      apiKey: Boolean(process.env.DSH_FAIRY_TTS_APIKEY),
      overridden: Boolean(process.env.DSH_FAIRY_TTS_URL || process.env.DSH_FAIRY_DOCS_URL || process.env.DSH_FAIRY_TTS_APIKEY),
    },
    effectivePrompt: referencePromptText(config),
  }
}

export { existsSync, REFERENCE_PROMPT_FALLBACK }
