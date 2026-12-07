import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readTtsConfig, writeTtsConfig, describeTtsConfig, saveReferenceAudio, boundCloudVoice, previewTtsConfig, ttsConfigPath } from '../lib/server/tts-config.js'
import { uploadCloudVoice } from '../lib/server/cloud-voice.js'
import { createLocalTtsTransport } from '../lib/server/local-tts-proxy.js'
import { EventEmitter } from 'node:events'
import { createFairyVoiceHandlers } from '../lib/index.js'

const wav = () => {
  const b = Buffer.alloc(364)
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34)
  b.write('data', 36); b.writeUInt32LE(320, 40)
  return b
}
const connection = { protocol: 'siliconflow', voiceMode: 'clone', model: 'test/model', apiKey: 'fixture-secret', ttsUrl: 'https://fixture.example/v1/audio/speech', docsUrl: 'https://fixture.example/v1/models', promptText: '这是原始录音。' }
async function isolated(run) {
  const prior = process.env.DSH_HOME
  const home = await mkdtemp(join(tmpdir(), 'fairy-cloud-test-'))
  process.env.DSH_HOME = home
  try { await run() } finally {
    if (prior === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prior
    await rm(home, { recursive: true, force: true })
  }
}
const save = () => saveReferenceAudio({ filename: 'ref.wav', audioBase64: wav().toString('base64') })
const registered = { fetchImpl: async () => Response.json({ uri: 'speech:fixture:voice' }) }

test('临时连接成功、失败和取消均不持久化，素材路径不可覆盖且跨源不复用密钥', () => isolated(async () => {
  await writeTtsConfig({ ...connection, protocol: 'openai', voiceMode: 'preset', voice: 'alloy' })
  const original = await readFile(ttsConfigPath(), 'utf8')
  const override = previewTtsConfig({ model: 'draft-model', voice: 'draft-voice', referenceAudio: 'attack.wav', referenceAudioPath: '/attack' })
  assert.equal(override.apiKey, 'fixture-secret')
  assert.equal(override.referenceAudio, 'fairy_ref.wav')
  assert.equal(override.referenceAudioPath, undefined)
  assert.equal(previewTtsConfig({ ttsUrl: 'https://other.example/tts' }).apiKey, '')
  assert.equal(previewTtsConfig({ docsUrl: 'https://other.example/status' }).apiKey, '')
  assert.equal(previewTtsConfig({ ttsUrl: 'https://other.example/tts', apiKey: 'new-key' }).apiKey, 'new-key')
  const transport = createLocalTtsTransport({ ttsTimeoutMs: 1000, statusTimeoutMs: 1000, fetchImpl: async (_url, options) => {
    if (options.method === 'GET') return new Response('ok')
    assert.equal(JSON.parse(options.body).model, 'draft-model')
    return new Response(wav())
  } })
  assert.equal((await transport.status(undefined, override)).available, true)
  const result = await transport.stream('试听', undefined, override)
  result.release()
  const failing = createLocalTtsTransport({ statusTimeoutMs: 1000, fetchImpl: async () => new Response('bad', { status: 401 }) })
  await assert.rejects(failing.status(undefined, override), { status: 401 })
  const cancelled = new AbortController()
  const waiting = createLocalTtsTransport({ ttsTimeoutMs: 1000, fetchImpl: async (_url, options) => new Promise((_, reject) => {
    options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
  }) })
  const pending = waiting.stream('试听', cancelled.signal, override)
  cancelled.abort('client-aborted')
  await assert.rejects(pending, { code: 'client-aborted' })
  assert.equal(await readFile(ttsConfigPath(), 'utf8'), original)
}))

test('POST 探活与试听使用请求草稿，鉴权错误可区分，已保存配置保持不变', () => isolated(async () => {
  await writeTtsConfig({ ...connection, protocol: 'openai', voiceMode: 'preset', voice: 'alloy' })
  const original = await readFile(ttsConfigPath(), 'utf8')
  const config = { model: 'temporary-model', voice: 'temporary-voice', apiKey: 'temporary-secret' }
  const req = (body) => {
    const value = new EventEmitter()
    value.method = 'POST'
    value[Symbol.asyncIterator] = async function* () { yield Buffer.from(JSON.stringify(body)) }
    return value
  }
  const res = () => {
    const value = new EventEmitter()
    value.setHeader = () => {}
    value.chunks = []
    value.write = (chunk) => { value.headersSent = true; value.chunks.push(Buffer.from(chunk)); return true }
    value.end = (chunk) => { if (chunk) value.chunks.push(Buffer.from(chunk)); value.writableEnded = true }
    return value
  }
  let unauthorized = false
  const handlers = createFairyVoiceHandlers({ fetchImpl: async (_url, options) => {
    assert.equal(options.headers.authorization, 'Bearer temporary-secret')
    if (options.method === 'GET') return new Response('', { status: unauthorized ? 401 : 200 })
    assert.equal(JSON.parse(options.body).model, 'temporary-model')
    assert.equal(JSON.parse(options.body).voice, 'temporary-voice')
    return new Response(wav(), { headers: { 'content-type': 'audio/wav' } })
  } })
  try {
    const status = res()
    await handlers.status(req({ config }), status)
    assert.equal(JSON.parse(Buffer.concat(status.chunks)).available, true)
    unauthorized = true
    const failed = res()
    await handlers.status(req({ config }), failed)
    assert.match(JSON.parse(Buffer.concat(failed.chunks)).reason, /鉴权失败.*401/)
    const audio = res()
    await handlers.tts(req({ text: '试听', config }), audio)
    assert.deepEqual(Buffer.concat(audio.chunks), wav())
    assert.equal(await readFile(ttsConfigPath(), 'utf8'), original)
  } finally { handlers.dispose() }
}))

test('云端上传原始字节和原文，复用 URI 合成且不发送本机路径', () => isolated(async () => {
  await writeTtsConfig(connection)
  const saved = await save()
  await uploadCloudVoice(saved, { fetchImpl: async (url, options) => {
    assert.equal(url, 'https://fixture.example/v1/uploads/audio/voice')
    assert.equal(options.headers.authorization, 'Bearer fixture-secret')
    assert.deepEqual(Buffer.from(await options.body.get('file').arrayBuffer()), wav())
    assert.equal(options.body.get('text'), connection.promptText)
    assert.equal(options.body.get('model'), connection.model)
    return Response.json({ uri: 'speech:fixture:voice' })
  } })
  assert.equal((await describeTtsConfig()).cloudVoice, 'speech:fixture:voice')
  assert.equal('cloudBinding' in await describeTtsConfig(), false)
  const transport = createLocalTtsTransport({ resolveConfig: () => savedConfig, ttsTimeoutMs: 1000, fetchImpl: async (_url, options) => {
    assert.deepEqual(JSON.parse(options.body), { model: connection.model, input: '新文本', voice: 'speech:fixture:voice', response_format: 'wav' })
    return new Response(wav(), { headers: { 'content-type': 'audio/wav' } })
  } })
  const savedConfig = await readTtsConfig()
  for (let i = 0; i < 2; i++) { const audio = await transport.stream('新文本'); audio.release(); }
}))

test('连接、密钥、模型、原文和同名文件替换均使音色绑定失效', () => isolated(async () => {
  for (const patch of [{ apiKey: 'new-key' }, { model: 'other/model' }, { promptText: '新原文' }, { ttsUrl: 'https://other.example/v1/audio/speech' }, { protocol: 'gpt-sovits' }, { voiceMode: 'preset' }]) {
    await writeTtsConfig(connection)
    await uploadCloudVoice(await save(), registered)
    await writeTtsConfig(patch)
    assert.equal(boundCloudVoice(await readTtsConfig()), '')
  }
  await writeTtsConfig(connection)
  await uploadCloudVoice(await save(), registered)
  await save()
  assert.equal(boundCloudVoice(await readTtsConfig()), '')
}))

test('上传期间配置修改不会被旧响应覆盖', () => isolated(async () => {
  await writeTtsConfig(connection)
  const saved = await save()
  let complete
  const pending = uploadCloudVoice(saved, { fetchImpl: () => new Promise((resolve) => { complete = resolve }) })
  await writeTtsConfig({ model: 'new-model', promptText: '新的原文' })
  complete(Response.json({ uri: 'speech:old:voice' }))
  await assert.rejects(pending, { code: 'cloud-config-changed' })
  assert.equal((await readTtsConfig()).model, 'new-model')
  assert.equal(boundCloudVoice(await readTtsConfig()), '')
}))

test('上传失败、非法 URI 与取消均不冒充创建成功，保留本地原件', () => isolated(async () => {
  await writeTtsConfig(connection)
  for (const result of [new Response('unauthorized', { status: 401 }), Response.json({ uri: 'file:wrong' }), Response.json({ id: 'file-id' })]) {
    const saved = await save()
    await assert.rejects(uploadCloudVoice(saved, { fetchImpl: async () => result }))
    assert.equal(boundCloudVoice(await readTtsConfig()), '')
    assert.deepEqual(await readFile(saved.file), wav())
  }
  const parent = new AbortController()
  const pending = uploadCloudVoice(await save(), { signal: parent.signal, fetchImpl: async (_url, options) => new Promise((_, reject) => {
    options.signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
  }) })
  parent.abort()
  await assert.rejects(pending, /上传已取消/)
}))

test('OpenAI 普通音色与 PCM 24kHz，复刻缺音色时禁止合成', () => isolated(async () => {
  await writeTtsConfig({ ...connection, protocol: 'openai', voiceMode: 'preset', voice: 'alloy', responseFormat: 'pcm' })
  let config = await readTtsConfig()
  const transport = createLocalTtsTransport({ resolveConfig: () => config, ttsTimeoutMs: 1000, fetchImpl: async (_url, options) => {
    assert.deepEqual(JSON.parse(options.body), { model: connection.model, input: '测试', voice: 'alloy', response_format: 'pcm' })
    return new Response(Buffer.alloc(320))
  } })
  const result = await transport.stream('测试')
  assert.equal(result.audioFormat, 'pcm')
  assert.equal(result.sampleRate, 24000)
  result.release()
  await writeTtsConfig(connection)
  config = await readTtsConfig()
  assert.throws(() => transport.stream('测试'), { code: 'cloud-voice-missing' })
}))

test('切换主机不复用旧密钥，客户端不能伪造云端绑定', () => isolated(async () => {
  await writeTtsConfig(connection)
  await writeTtsConfig({ ttsUrl: 'https://new.example/v1/audio/speech', cloudBinding: { uri: 'speech:forged', fingerprint: 'a'.repeat(64) } })
  assert.equal((await readTtsConfig()).apiKey, '')
  assert.equal(boundCloudVoice(await readTtsConfig()), '')
}))

test('取消后迟到的成功上传响应不能绑定音色', () => isolated(async () => {
  await writeTtsConfig(connection)
  const controller = new AbortController()
  let complete
  const pending = uploadCloudVoice(await save(), { signal: controller.signal, fetchImpl: () => new Promise((resolve) => { complete = resolve }) })
  controller.abort()
  complete(Response.json({ uri: 'speech:late:voice' }))
  await assert.rejects(pending, { code: 'client-aborted' })
  assert.equal(boundCloudVoice(await readTtsConfig()), '')
}))
