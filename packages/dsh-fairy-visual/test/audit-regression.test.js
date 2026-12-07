import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import vm from 'node:vm'
import ts from 'typescript'
import { apply, validateScope, Config } from '../src/index.js'
import { composePersonaPrompt, listCorpus, readCorpus } from '../src/persona.js'
import { renderPrompt } from '@deepseek-ai/dsh-system-prompt'

test('人设文本符合宿主同步契约，配置保存后实际渲染并随关闭、卸载清空', async () => {
  const home = await mkdtemp(join(tmpdir(), 'fairy-persona-contract-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const effects = []
  let section, handler
  const service = { section(value) { section = value; return () => {} } }
  const ctx = {
    logger: { error() {} },
    effect(action) { const dispose = action(); if (typeof dispose === 'function') effects.push(dispose) },
    inject(names, action) {
      if (names.includes('systemPrompt')) action({ get: () => service, effect: ctx.effect })
      if (names.includes('webServer')) action({ get: () => ({ register(route) { handler = route.handler; return () => {} } }), effect: ctx.effect })
    },
  }
  apply(ctx)
  async function request(path, value) {
    const req = Readable.from(value === undefined ? [] : [Buffer.from(JSON.stringify({ value }))])
    req.url = path; req.method = value === undefined ? 'GET' : 'PUT'; req.headers = {}
    let body
    await handler(req, { writeHead() { return this }, end(text) { body = text } })
    return JSON.parse(body)
  }
  const render = () => {
    const text = section.text({})
    assert.equal(typeof text, 'string')
    return renderPrompt({ sections: [{ ...section, text }], contexts: [], variables: {}, tools: [] })
  }
  try {
    await request('/dsh-fairy/persona')
    assert.match(render(), /Fairy/)
    await request('/dsh-fairy/settings?ns=fairy-persona', { text: '自定义人设内容', enabled: true })
    assert.match(render(), /自定义人设内容/)
    await request('/dsh-fairy/settings?ns=fairy-identity', { mode: 'custom', customName: '验收称呼' })
    assert.match(render(), /验收称呼/)
    await request('/dsh-fairy/settings?ns=fairy-persona', { enabled: false })
    assert.equal(render(), '')
    await request('/dsh-fairy/settings?ns=fairy-persona', { enabled: true })
    assert.match(render(), /自定义人设内容/)
    effects.reverse().forEach(dispose => dispose())
    assert.equal(render(), '')
  } finally {
    effects.forEach(dispose => dispose())
    if (previous === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previous
    await rm(home, { recursive: true, force: true })
  }
})

test('主题完整读改写串行，非法DTO/namespace和坏文件拒绝覆盖', async () => {
  const home = await mkdtemp(join(tmpdir(), 'fairy-visual-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const effects = []
  let handler
  const ctx = {
    logger: { error() {} },
    effect(action) { const dispose = action(); if (typeof dispose === 'function') effects.push(dispose) },
    inject(names, action) {
      if (names.includes('webServer')) action({ get: () => ({ register(route) { handler = route.handler; return () => {} } }), effect: ctx.effect })
    },
  }
  apply(ctx)
  async function request(ns, value) {
    const req = Readable.from(value === undefined ? [] : [Buffer.from(JSON.stringify({ value }))])
    req.url = `/dsh-fairy/settings?ns=${ns}`; req.method = value === undefined ? 'GET' : 'PUT'; req.headers = {}
    let status, body
    const res = { writeHead(code) { status = code; return this }, end(text) { body = text } }
    await handler(req, res)
    return { status, body: JSON.parse(body) }
  }
  try {
    const legacyFile = join(home, 'fairy-visual', 'settings.json')
    await request('fairy-visual', { enabled: true })
    for (const mascotMode of ['stage', 'floating']) {
      await writeFile(legacyFile, JSON.stringify({ version: 2, enabled: true, mascotMode, mascotScale: .8 }))
      const migrated = (await request('fairy-visual')).body.value
      assert.equal(migrated.mascotFloating, true)
      assert.equal(migrated.mascotScale, .8)
      assert.equal('mascotMode' in migrated, false)
    }
    const patches = [{ enabled: true }, { theme: 'light' }, { mascotScale: 0.8 }, { composerDockHeight: 222 }, { mascotFloating: false }]
    const results = await Promise.all(Array.from({ length: 25 }, (_, i) => request('fairy-visual', patches[i % patches.length])))
    assert.ok(results.every((value) => value.status === 200))
    const value = (await request('fairy-visual')).body.value
    for (const patch of patches) for (const [key, item] of Object.entries(patch)) assert.equal(value[key], item)
    assert.equal(value.accent, 'mist-silver')
    assert.equal(value.mascotFloating, false)
    assert.equal((await request('fairy-visual', { mascotFloating: 'false' })).status, 400)
    assert.equal((await request('fairy-visual', { mascotMode: 'stage' })).status, 400)
    assert.equal((await request('fairy-visual')).body.value.mascotFloating, false)
    assert.equal((await request('fairy-visual', { mascotFloating: true })).body.value.mascotFloating, true)
    assert.equal('mascotMode' in JSON.parse(await readFile(legacyFile, 'utf8')), false)
    for (const accent of ['mist-silver', 'soft-lilac', 'mist-silver']) {
      assert.equal((await request('fairy-visual', { accent })).status, 200)
      const saved = (await request('fairy-visual')).body.value
      assert.equal(saved.accent, accent)
      assert.equal(saved.theme, 'light')
    }
    assert.equal((await request('fairy-visual', { accent: 'unknown' })).status, 400)
    assert.equal((await request('fairy-visual')).body.value.accent, 'mist-silver')
    await writeFile(join(home, 'fairy-visual/settings.json'), JSON.stringify({ ...value, accent: 'fairy-blue' }))
    assert.equal((await request('fairy-visual')).body.value.accent, 'mist-silver')
    assert.equal((await request('fairy-visual', { accent: 'fairy-blue' })).status, 400)
    assert.equal((await request('fairy-visual', { mascotVisible: false })).status, 200)
    const migrated = JSON.parse(await readFile(join(home, 'fairy-visual/settings.json'), 'utf8'))
    assert.equal(migrated.accent, 'mist-silver')
    assert.equal(migrated.theme, value.theme)
    assert.equal(migrated.composerDockHeight, value.composerDockHeight)
    for (const [ns, patch] of [['fairy-visual', { version: 999 }], ['fairy-visual', { enabled: 'true' }], ['fairy-identity', { household: [{}] }], ['fairy-persona', { corpus: ['style/fairy_real_ai_antipatterns.json'] }]]) assert.equal((await request(ns, patch)).status, 400)
    for (const ns of ['constructor', 'toString', 'unknown']) assert.equal((await request(ns)).status, 400)
    const file = join(home, 'fairy-visual', 'identity.json')
    await writeFile(file, '{broken')
    assert.equal((await request('fairy-identity')).status, 500)
    assert.equal((await request('fairy-identity', { customName: '不得覆盖' })).status, 500)
    assert.equal(await readFile(file, 'utf8'), '{broken')
    assert.equal(Config['~standard'].validate({ bodyTimeoutMs: 1500 }).value.bodyTimeoutMs, 1500)
    assert.ok(Config['~standard'].validate({ bodyTimeoutMs: -1 }).issues)
    assert.throws(() => validateScope('fairy-persona', []))
  } finally {
    effects.reverse().forEach((dispose) => dispose())
    if (previous === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previous
    await rm(home, { recursive: true, force: true })
  }
})
test('在线浏览/插入和prompt编排统一遵守随包允许列表', () => {
  assert.ok(listCorpus().length)
  assert.ok(!listCorpus().some((entry) => entry.id === 'ASSET-BOUNDARIES.json' || entry.id.includes('antipatterns')))
  assert.equal(readCorpus('style/fairy_real_ai_antipatterns.json'), null)
  assert.equal(composePersonaPrompt({ persona: { corpus: ['style/fairy_real_ai_antipatterns.json'] } }).corpus.length, 0)
})
async function loadTs(file, globals = {}) {
  const source = await readFile(new URL(`../src/client/${file}`, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const sandbox = { exports: {}, setTimeout, clearTimeout, AbortController, DOMException, console, ...globals }
  vm.runInNewContext(code, sandbox)
  return sandbox.exports
}
const flush = () => new Promise((resolve) => setImmediate(resolve))
test('部署按钮覆盖部署、启动、停止与失败恢复，慢请求期间保持禁用', async () => {
  const { deploymentView } = await loadTs('deployment-state.ts')
  for (const [phase, installed, tag, label, action, disabled] of [
    ['idle', false, '未部署', '一键部署', 'deploy', false],
    ['models', false, '部署中', '正在部署', 'deploy', true],
    ['installed', true, '已部署', '启动服务', 'start', false],
    ['starting', true, '启动中', '正在启动', 'start', true],
    ['ready', true, '运行中', '停止服务', 'stop', false],
    ['stopping', true, '停止中', '正在停止', 'start', true],
    ['stopped', true, '已停止', '启动服务', 'start', false],
    ['error', true, '启动失败', '重试启动', 'start', false],
    ['error', false, '部署失败', '重试部署', 'deploy', false],
  ]) {
    const view = deploymentView({ phase, installed, supported: true })
    assert.deepEqual([view.tag, view.label, view.action, view.disabled], [tag, label, action, disabled])
  }
  assert.equal(deploymentView({ phase: 'ready', installed: true, supported: true }, 'stop').label, '正在停止')
  assert.equal(deploymentView({ phase: 'idle', supported: true }, 'deploy').disabled, true)
  assert.equal(deploymentView({ phase: 'models', supported: true, busy: true }).cancel, true)
  assert.equal(deploymentView({ phase: 'starting', installed: true, supported: true }).cancel, false)
  assert.equal(deploymentView({ installed: true, supported: false }).disabled, true)
})
test('旧亮青与缺省配置回落到雾银，两套配色与日夜模式独立', async () => {
  const { default: normalizer } = await loadTs('settings-normalizer.ts')
  assert.equal(normalizer.migrateVisualSettings({}).accent, 'mist-silver')
  assert.equal(normalizer.migrateVisualSettings({ accent: 'invalid' }).accent, 'mist-silver')
  assert.equal(normalizer.migrateVisualSettings({ accent: 'fairy-blue' }).accent, 'mist-silver')
  for (const accent of ['mist-silver', 'soft-lilac']) {
    const current = normalizer.migrateVisualSettings({ enabled: true, theme: 'light', accent })
    assert.equal(current.accent, accent)
    assert.equal(normalizer.normalizeSetting('theme', 'dark', current), 'dark')
    assert.equal(normalizer.migrateVisualSettings({ ...current, theme: 'dark' }).accent, accent)
  }
})
test('会话浮球默认开启，旧模式迁移且显式关闭保留可见性与缩放', async () => {
  const { default: normalizer } = await loadTs('settings-normalizer.ts')
  assert.equal(normalizer.migrateVisualSettings({}).mascotFloating, true)
  for (const mascotMode of ['stage', 'floating', 'invalid']) {
    assert.equal(normalizer.migrateVisualSettings({ mascotMode }).mascotFloating, true)
  }
  const next = normalizer.migrateVisualSettings({ mascotFloating: false, mascotVisible: false, mascotScale: .8 })
  assert.equal(next.mascotFloating, false)
  assert.equal(next.mascotVisible, false)
  assert.equal(next.mascotScale, .8)
  assert.equal(normalizer.normalizeSetting('mascotFloating', true, next), true)
})
test('会话投影区分已有ID的空白、首次运行、完成和新对话绑定加载', async () => {
  const constants = await loadTs('constants.ts')
  const normalizer = await loadTs('settings-normalizer.ts')
  const { Controller } = await loadTs('controller.ts', {
    require(name) {
      if (name === './constants') return constants
      if (name === './settings-normalizer') return normalizer
      if (name === './utils') return { deriveSessionActivity: () => 'normal' }
      if (name === './controller-lifecycle') return { default: { ownControllerLifecycle: () => ({}), disposeControllerLifecycle() {} } }
      if (name === './mascot-runtime' || name === './visual-transitions') return { default: {} }
      throw new Error(name)
    },
  })
  let id = 'blank-with-id', snapshot = { blank: true, running: false }, change, onSession
  const session = { getSnapshot: () => snapshot, subscribe: (listener) => { onSession = listener; return () => {} } }
  const source = {
    subscribe: (listener) => { change = listener; return () => {} },
    currentId: () => id,
    binding: () => id === 'loading' ? null : { session },
  }
  const controller = new Controller({
    getSnapshot: () => ({ value: { enabled: true } }), subscribe: () => () => {},
  }, source, {
    hostTheme: { getTheme: () => ({ active: { colorScheme: 'dark' } }) },
    mascotRuntime: {}, modeProjection: { syncDocumentMode() {} },
    visualTransitions: {
      createModeTransition: () => ({ trigger() {} }),
      createSessionTransition: () => ({ trigger() {} }),
      createThemeTransition: () => ({}),
    },
  })
  assert.equal(controller.state.sessionId, id)
  assert.equal(controller.state.lifecycle, 'idle')
  snapshot = { blank: true, running: true }; onSession()
  assert.equal(controller.state.lifecycle, 'running')
  snapshot = { blank: false, running: false }; onSession()
  assert.equal(controller.state.lifecycle, 'completed')
  id = 'loading'; change()
  assert.equal(controller.state.lifecycle, 'idle')
  assert.equal(controller.state.sessionId, id)
  id = 'new-blank'; snapshot = { blank: true, running: false }; change()
  assert.equal(controller.state.lifecycle, 'idle')
  assert.equal(controller.state.settings.mascotFloating, true)
})
test('主题只跟随宿主解析模式，旧配置和其他设置回声不得覆盖，快捷按钮只写宿主', async () => {
  const constants = await loadTs('constants.ts')
  const normalizer = await loadTs('settings-normalizer.ts')
  const projected = []
  let onSettings, controller, theme = 'light', preference = 'system'
  let stored = { enabled: true, theme: 'dark', accent: 'mist-silver' }
  const writes = []
  const settings = {
    getSnapshot: () => ({ value: stored }),
    subscribe: (listener) => { onSettings = listener; return () => {} },
    set: async (field, value) => { writes.push(field); stored = { ...stored, [field]: value }; onSettings(); return stored },
  }
  const hostTheme = {
    getTheme: () => ({ preference, active: { colorScheme: theme } }),
    setTheme: (value) => { preference = value; theme = value; controller.syncHostTheme() },
  }
  const { Controller } = await loadTs('controller.ts', {
    require(name) {
      if (name === './constants') return constants
      if (name === './settings-normalizer') return normalizer
      if (name === './utils') return {}
      if (name === './controller-lifecycle') return { default: { ownControllerLifecycle: () => ({}), disposeControllerLifecycle() {} } }
      if (name === './mascot-runtime' || name === './visual-transitions') return { default: {} }
      throw new Error(name)
    },
  })
  controller = new Controller(settings, { subscribe: () => () => {}, currentId: () => undefined }, {
    hostTheme, mascotRuntime: {},
    modeProjection: { syncDocumentMode: (snapshot) => projected.push(snapshot.value) },
    visualTransitions: { createModeTransition: () => ({ trigger() {} }), createSessionTransition: () => ({}), createThemeTransition: () => ({ run: (write) => write() }) },
  })
  assert.equal(controller.getSnapshot().settings.theme, 'light')
  assert.equal(stored.theme, 'dark')
  theme = 'dark'; controller.syncHostTheme()
  assert.equal(projected.at(-1).theme, 'dark')
  theme = 'light'; controller.syncHostTheme()
  assert.equal(preference, 'system')
  await controller.set('accent', 'soft-lilac')
  assert.equal(projected.at(-1).theme, 'light')
  assert.equal(projected.at(-1).accent, 'soft-lilac')
  await controller.set('theme', 'dark')
  assert.equal(preference, 'dark')
  assert.equal(projected.at(-1).theme, 'dark')
  assert.deepEqual(writes, ['accent'])
  await controller.set('enabled', false)
  theme = 'light'; controller.syncHostTheme()
  await controller.set('enabled', true)
  assert.equal(projected.at(-1).theme, 'light')
  assert.equal(projected.at(-1).accent, 'soft-lilac')
  // 宿主回滚失败写入时，所有 Fairy 表面同样回滚，不主动写回主题。
  theme = 'dark'; controller.syncHostTheme()
  assert.equal(controller.getSnapshot().settings.theme, 'dark')
})
test('配色投影随关闭和卸载清理，重新开启恢复保存方案', async () => {
  const attributes = new Map()
  const root = { setAttribute: (key, value) => attributes.set(key, value), removeAttribute: (key) => attributes.delete(key) }
  const constants = await loadTs('constants.ts')
  const { createDocumentModeProjection } = await loadTs('utils.ts', {
    require(name) {
      if (name === './constants.js') return constants
      if (name === './comfort-detector.js') return { deriveSessionComfort: () => false }
      if (name === './reasoning-slider.js') return {}
      throw new Error(name)
    },
    document: { documentElement: root, querySelectorAll: () => [] },
  })
  const projection = createDocumentModeProjection()
  const value = { enabled: true, accent: 'mist-silver', theme: 'dark' }
  projection.syncDocumentMode({ status: 'ready', value })
  assert.equal(attributes.get(constants.ACCENT_ATTR), 'mist-silver')
  projection.syncDocumentMode({ status: 'loading', value: { ...value, accent: 'soft-lilac' } })
  assert.equal(attributes.get(constants.ACCENT_ATTR), 'mist-silver')
  projection.syncDocumentMode({ value: { ...value, enabled: false } })
  assert.equal(attributes.has(constants.ACCENT_ATTR), false)
  projection.syncDocumentMode({ value })
  assert.equal(attributes.get(constants.ACCENT_ATTR), 'mist-silver')
  projection.dispose()
  assert.equal(attributes.has(constants.ACCENT_ATTR), false)
})
test('设置句柄单字段串行，旧GET不吞待保存输入，失败按已提交值回滚', async () => {
  const requests = []
  const events = []
  const { default: module } = await loadTs('scope-shim.ts', {
    fetch: (url, init) => new Promise((resolve) => requests.push({ url, init, resolve })),
    document: { documentElement: { dispatchEvent: (event) => events.push(event) } },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail } },
  })
  const handle = module.createSettingsHandle('fairy-identity')
  const a = handle.set('customName', 'A')
  const b = handle.set('customName', 'AB')
  requests[0].resolve({ ok: true, json: async () => ({ ok: true, value: { customName: 'stored' } }) })
  await flush()
  assert.equal(handle.getSnapshot().value.customName, 'AB')
  assert.deepEqual(JSON.parse(requests[1].init.body), { value: { customName: 'A' } })
  requests[1].resolve({ ok: true, json: async () => ({ ok: true, value: { customName: 'A' } }) })
  await a; await flush()
  assert.equal(handle.getSnapshot().value.customName, 'AB')
  requests[2].resolve({ ok: false, status: 500 })
  await assert.rejects(b)
  assert.equal(handle.getSnapshot().value.customName, 'A')
  assert.equal(handle.getSnapshot().status, 'error')
  handle.dispose()
})
test('卸载在fetch或json等待窗均禁止广播，拒绝后续请求并取消信号', async () => {
  for (const window of ['fetch', 'json']) {
    let complete, body, signal, count = 0
    const { default: module } = await loadTs('scope-shim.ts', {
      fetch: (_url, init) => { signal = init.signal; return new Promise((resolve) => { complete = resolve }) },
      document: { documentElement: { dispatchEvent: () => count++ } }, CustomEvent: class {},
    })
    const handle = module.createSettingsHandle('fairy-persona')
    if (window === 'json') { complete({ ok: true, json: () => new Promise((resolve) => { body = resolve }) }); await flush() }
    handle.dispose()
    assert.equal(signal.aborted, true)
    if (window === 'fetch') complete({ ok: true, json: async () => ({ ok: true, value: { text: 'late' } }) })
    else body({ ok: true, value: { text: 'late' } })
    await flush()
    assert.equal(count, 0)
    await assert.rejects(handle.set('text', 'after-dispose'), /卸载/)
  }
})
test('人设正文与开关一次提交，失败同时回滚而不泄露半更新状态', async () => {
  const requests = []
  const { default: module } = await loadTs('scope-shim.ts', {
    fetch: (url, init) => new Promise((resolve) => requests.push({ url, init, resolve })),
  })
  const handle = module.createSettingsHandle('fairy-persona')
  requests[0].resolve({ ok: true, json: async () => ({ ok: true, value: { text: '旧人设', enabled: true, corpus: [] } }) })
  await flush()
  try {
    const failed = handle.setMany({ text: '新人设', enabled: false })
    await flush()
    assert.equal(requests.length, 2)
    assert.deepEqual(JSON.parse(requests[1].init.body), { value: { text: '新人设', enabled: false } })
    requests[1].resolve({ ok: false, status: 500 })
    await assert.rejects(failed)
    assert.equal(handle.getSnapshot().value.text, '旧人设')
    assert.equal(handle.getSnapshot().value.enabled, true)
    const saved = handle.setMany({ text: '新人设', enabled: false })
    await flush()
    requests[2].resolve({ ok: true, json: async () => ({ ok: true, value: { text: '新人设', enabled: false, corpus: [] } }) })
    const value = await saved
    assert.equal(value.text, '新人设')
    assert.equal(value.enabled, false)
    assert.equal(requests.length, 3)
  } finally { handle.dispose() }
})
test('试听解码晚到或超时后不启动音源，PCM遵守响应采样率', async () => {
  const text = await readFile(new URL('../src/client/index.tsx', import.meta.url), 'utf8')
  const file = ts.createSourceFile('index.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  let declaration
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === 'playAudio') declaration = node
    ts.forEachChild(node, visit)
  }
  visit(file)
  const code = ts.transpileModule(`const ${declaration.getText(file)}; exports.playAudio = playAudio`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  let decoded, ended, starts = 0, closes = 0, rate, resumes = 0
  class Audio {
    state = 'suspended'
    destination = {}
    async resume() { resumes++; this.state = 'running' }
    decodeAudioData() { return new Promise((resolve) => { decoded = resolve }) }
    createBuffer(_channels, size, sampleRate) { rate = sampleRate; return { getChannelData: () => new Float32Array(size) } }
    createBufferSource() { return { connect() {}, disconnect() {}, stop() {}, start() { starts++; ended = this.onended } } }
    async close() { closes++ }
  }
  const sandbox = { exports: {}, window: { AudioContext: Audio }, Uint8Array, Int16Array }
  vm.runInNewContext(code, sandbox)
  const wav = new Uint8Array([82, 73, 70, 70]).buffer
  for (const cancel of ['unmount', 'timeout']) {
    const owner = { active: true, controller: new AbortController() }
    const result = sandbox.exports.playAudio(wav, 'audio/wav', owner)
    await flush()
    if (cancel === 'unmount') owner.active = false
    else owner.controller.abort()
    decoded({})
    await result
    assert.equal(starts, 0)
  }
  assert.equal(closes, 2)
  const owner = { active: true, controller: new AbortController() }
  let finished = false
  const playback = sandbox.exports.playAudio(new Int16Array([0, 1, -1]).buffer, 'audio/pcm', owner, 24000).then(() => { finished = true })
  await flush()
  assert.equal(rate, 24000)
  assert.equal(starts, 1)
  assert.equal(finished, false)
  ended()
  await playback
  assert.equal(finished, true)
  assert.equal(resumes, 3)
  await assert.rejects(sandbox.exports.playAudio(new ArrayBuffer(0), 'audio/pcm', owner), /空音频/)
  const cancelled = { active: true, controller: new AbortController() }
  const pending = sandbox.exports.playAudio(new Int16Array([1, -1]).buffer, 'audio/pcm', cancelled)
  await flush()
  cancelled.controller.abort()
  await pending
  assert.equal(closes, 4)
})
test('主题跟随官方uiSession.adapter.current，切换会话即时通知', async () => {
  let key = 'a', listener
  const { default: module } = await loadTs('session-source.ts')
  const source = module.createSessionSource({ uiSession: { adapter: { current: {
    getSnapshot: () => ({ key }), subscribe(callback) { listener = callback; return () => { listener = null } },
  } } }, sessions: { list: { getSnapshot: () => ({ ids: ['a', 'b'] }) }, binding: (id) => ({ id }) } })
  assert.equal(source.currentId(), 'a')
  let selected
  const off = source.subscribe(() => { selected = source.currentId() })
  key = 'b'; listener()
  assert.equal(selected, 'b')
  assert.equal(source.binding(selected).id, 'b')
  off(); assert.equal(listener, null)
})
