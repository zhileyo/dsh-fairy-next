import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { Context } from '@deepseek-ai/cordis'
import { readModernClient } from '../../../tools/client-source.mjs'

const require = createRequire(import.meta.url)
const names = ['startup', 'balance', 'dock', 'visual', 'speech'].map((name) => `dsh-fairy-${name}`)
const packageRoot = new URL('../../', import.meta.url)
const baselineRoot = new URL('../../../docs/refactor/baseline/', import.meta.url)
const manifest = JSON.parse(await readFile(new URL('manifest.json', baselineRoot), 'utf8'))

function sandbox(selection = null) {
  const attributes = new Map()
  const timers = new Map()
  const requests = []
  const errors = []
  let timerId = 0
  const element = () => ({
    style: { setProperty() {}, removeProperty() {} },
    setAttribute() {}, removeAttribute() {}, remove() {},
    querySelector() { return null }, querySelectorAll() { return [] },
    appendChild() {},
  })
  const root = {
    ...element(),
    hasAttribute: (name) => attributes.has(name),
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
  }
  const context = {
    document: {
      documentElement: root,
      body: element(), head: element(), visibilityState: 'visible',
      getElementById() { return null }, createElement: element,
      querySelector() { return null }, querySelectorAll() { return [] },
      addEventListener() {}, removeEventListener() {},
    },
    localStorage: { getItem(key) { return key === 'dsh.fairy.frontend' ? selection : null } },
    console: { info() {}, log() {}, warn() {}, error(...args) { errors.push(args) } },
    AbortController, DOMException, URL, TextDecoder, TextEncoder,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail } },
    setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, delay }); return id },
    clearTimeout(id) { timers.delete(id) },
    fetch(url) {
      requests.push(String(url))
      return Promise.resolve({ ok: true, status: 200, json: async () => ({ value: {} }) })
    },
    window: { addEventListener() {}, removeEventListener() {}, dispatchEvent() {} },
  }
  return { context, timers, requests, errors }
}

async function load(name, selection = null, baseline = false) {
  const state = sandbox(selection)
  let definition
  state.context.window.__ModuleLoader__ = { load(value) { definition = value } }
  const source = await readFile(new URL(`${name}${baseline ? '.js' : '/lib/client.js'}`, baseline ? baselineRoot : packageRoot), 'utf8')
  vm.runInNewContext(source, state.context)
  const exported = definition.factory((id) => {
    if (id === '@deepseek-ai/dsh-client-ui-primitives') return { Tooltip: 'span', IconPlayOutline16: 'span', IconStopFill16: 'span' }
    return require(id)
  })
  return { ...state, plugin: exported.default ?? exported, source }
}

function directContext() {
  const cleanups = []
  const registrations = []
  let clears = 0
  let starts = 0
  const ctx = {
    theme: {
      getTheme: () => ({ preference: 'dark', active: { colorScheme: 'dark' } }),
      setTheme() {},
    },
    on() { return () => {} },
    sessions: {
      clear() { clears++ },
      list: { getSnapshot: () => ({ phase: 'ready', ids: [], byId: {}, current: undefined }), subscribe: () => () => {} },
      create: async () => 'blank',
      binding: () => null,
    },
    uiSession: { adapter: { current: { getSnapshot: () => ({}), subscribe: () => () => {} } }, current: { getSnapshot: () => ({}), subscribe: () => () => {} } },
    workspaces: { list: { getSnapshot: () => ({ phase: 'ready', items: [], baselinesReady: true }), subscribe: () => () => {} }, startSession() { starts++ } },
    uiWorkspace: { connectWorkspace: async () => 'blank', openSession() {}, startSession() { starts++ } },
    slots: {
      inject(_name, callback) { return callback() },
      register(definition, render) { registrations.push({ definition, render }); return () => {} },
    },
    get(name) { return this[name] },
    provide(name, value) { this[name] = value },
    plugin(provider) { provider.apply(this) },
    inject(_keys, callback) { callback(this) },
    effect(factory) { const cleanup = factory(); if (typeof cleanup === 'function') cleanups.push(cleanup) },
  }
  return { ctx, registrations, cleanups, counts: () => ({ clears, starts }) }
}

test('five frozen factories retain their SHA-256 baseline', async () => {
  for (const name of names) {
    const source = await readFile(new URL(`${name}.js`, baselineRoot), 'utf8')
    assert.equal(createHash('sha256').update(source).digest('hex'), manifest.packages[name], name)
  }
})

test('per-package legacy selection executes exactly the frozen factory', async () => {
  for (const name of names) {
    const selected = await load(name, JSON.stringify({ default: 'modern', [name]: 'legacy' }))
    const frozen = await load(name, null, true)
    assert.equal(selected.plugin.apply.toString(), frozen.plugin.apply.toString(), name)
    assert.deepEqual(Array.from(selected.plugin.inject), Array.from(frozen.plugin.inject), name)
  }
})

test('default modern and malformed selection preserve original slots and include approved model-menu contribution', async () => {
  for (const name of names) {
    const old = await load(name, null, true)
    const modern = await load(name)
    const malformed = await load(name, '{invalid')
    assert.equal(modern.plugin.apply.toString(), malformed.plugin.apply.toString(), name)
    const oldCtx = directContext()
    const newCtx = directContext()
    old.plugin.apply(oldCtx.ctx)
    modern.plugin.apply(newCtx.ctx)
    const expected = JSON.parse(JSON.stringify(oldCtx.registrations.map((item) => item.definition)))
    if (name === 'dsh-fairy-visual') expected.unshift({
      name: 'conversation.input.model.options', id: 'dsh-fairy-inline-reasoning', order: -100, locale: 'model',
    })
    assert.deepEqual(JSON.parse(JSON.stringify(newCtx.registrations.map((item) => item.definition))), expected, name)
    assert.deepEqual(modern.requests, old.requests, name)
    if (name === 'dsh-fairy-startup') {
      assert.deepEqual(newCtx.counts(), { clears: 0, starts: 0 }, '等待原生初始化，不调用旧导航')
    } else assert.deepEqual(newCtx.counts(), oldCtx.counts(), name)
    newCtx.cleanups.reverse().forEach((cleanup) => cleanup())
    oldCtx.cleanups.reverse().forEach((cleanup) => cleanup())
    assert.equal(modern.timers.size, 0, `${name} has no plugin timer after disposal`)
    assert.equal(modern.errors.length, 0, `${name} has no plugin lifecycle error`)
  }
})

test('real Cordis accepts a replacement speech provider and unloads dependent slots', async () => {
  const { plugin, timers } = await load('dsh-fairy-speech')
  const context = new Context()
  const registrations = new Map()
  context.provide('slots', {
    inject(_name, callback) { return callback() },
    register(definition, render) {
      registrations.set(definition.id, render)
      return () => registrations.delete(definition.id)
    },
  })
  context.provide('sessions', { list: { getSnapshot: () => ({}), subscribe: () => () => {} } })
  context.provide('uiSession', { adapter: { current: { getSnapshot: () => ({}), subscribe: () => () => {} } } })
  const replacement = { prepare: async () => [], status: async () => ({ available: true }), stream: async () => new Response() }
  const provider = context.plugin({ apply(scope) { scope.provide('fairySpeechTransport', replacement) } })
  await provider
  const consumer = context.plugin(plugin)
  await consumer
  assert.equal(context.get('fairySpeechTransport'), replacement)
  assert.equal(registrations.size, 2)
  await provider.dispose()
  assert.equal(registrations.size, 0)
  assert.equal(timers.size, 0)
  const restoredProvider = context.plugin({ apply(scope) { scope.provide('fairySpeechTransport', replacement) } })
  await restoredProvider
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(registrations.size, 2, 'service restoration rebuilds the consumer scope')
  await consumer.dispose()
  assert.equal(registrations.size, 0)
  await restoredProvider.dispose()
})

test('two speech plugin instances release only their own registrations and provider', async () => {
  const { plugin } = await load('dsh-fairy-speech')
  const instances = []
  for (let index = 0; index < 2; index++) {
    const context = new Context()
    const slots = new Map()
    context.provide('slots', {
      inject(_name, callback) { return callback() },
      register(definition, render) {
        slots.set(definition.id, render)
        return () => slots.delete(definition.id)
      },
    })
    context.provide('sessions', { list: { getSnapshot: () => ({}), subscribe: () => () => {} } })
    context.provide('uiSession', { adapter: { current: { getSnapshot: () => ({}), subscribe: () => () => {} } } })
    const fork = context.plugin(plugin)
    await fork
    instances.push({ context, fork, slots })
  }
  assert.notEqual(instances[0].context.get('fairySpeechTransport'), instances[1].context.get('fairySpeechTransport'))
  assert.equal(instances[0].slots.size, 2)
  assert.equal(instances[1].slots.size, 2)
  await instances[0].fork.dispose()
  assert.equal(instances[0].slots.size, 0)
  assert.equal(instances[1].slots.size, 2)
  assert.ok(instances[1].context.get('fairySpeechTransport'))
  await instances[1].fork.dispose()
  assert.equal(instances[1].slots.size, 0)
})

test('modern tests read only the active implementation region', async () => {
  for (const name of names) {
    const source = await readModernClient(new URL(`${name}/lib/client.js`, packageRoot))
    assert.ok(!source.includes('dsh.fairy.frontend'))
    assert.ok(!source.includes('// DSH_FAIRY_CLIENT_DIAGNOSTICS_BEGIN'))
  }
})
