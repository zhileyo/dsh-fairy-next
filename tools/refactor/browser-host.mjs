import React from 'react'
import * as jsx from 'react/jsx-runtime'
import * as client from 'react-dom/client'
import * as dom from 'react-dom'

// 使用真实 React 渲染，仅替代宿主服务；不把模拟槽位当作真实 DSH 的验收证据。
const definitions = new Map()
window.__ModuleLoader__ = { load(definition) { definitions.set(definition.id, definition) } }
const store = (snapshot) => {
  const listeners = new Set()
  return { getSnapshot: () => snapshot, subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    setSnapshot(value) { snapshot = value; listeners.forEach((listener) => listener()) } }
}
const cleanup = []
const slots = []
const sessionSnapshot = { id: 'empty-chat', chat: { order: [], nodes: new Map(), legacy: { nodes: [], runningCalls: [] } } }
const selection = store({ key: 'empty-chat' })
const useSession = (selector) => React.useMemo(() => selector(sessionSnapshot), [selector])
const events = new Map()
let theme = window.__FAIRY_THEME__ || 'dark'
const ctx = {
  theme: {
    getTheme: () => ({ preference: theme, active: { colorScheme: theme } }),
    setTheme(value) {
      theme = value
      document.body.toggleAttribute('data-ds-dark-theme', value === 'dark')
      events.get('theme/change')?.forEach(listener => listener(this.getTheme()))
    },
  },
  on(name, listener) {
    if (!events.has(name)) events.set(name, new Set())
    events.get(name).add(listener)
    const off = () => events.get(name).delete(listener)
    cleanup.push(off)
    return off
  },
  sessions: { list: store({ ids: ['empty-chat'], phase: 'ready', byId: { 'empty-chat': { blank: true } } }), binding: () => null, clear() {} },
  uiSession: { adapter: { current: selection }, current: selection },
  uiWorkspace: { connectWorkspace() {}, openSession() {} },
  workspaces: { list: store({ phase: 'ready', items: [] }), startSession() {} },
  slots: {
    inject(_name, factory) { return factory() },
    register(definition, render) {
      const slot = { definition, render }
      slots.push(slot)
      return () => { const index = slots.indexOf(slot); if (index >= 0) slots.splice(index, 1) }
    },
  },
  get(name) { return this[name] },
  provide(name, value) { this[name] = value },
  plugin(plugin) { plugin.apply(this) },
  inject(_names, apply) { apply(this) },
  effect(factory) { const off = factory(); if (typeof off === 'function') cleanup.push(off) },
}
window.auditSelectSession = (key) => selection.setSnapshot({ key })
const primitives = {
  Tooltip: ({ children }) => children,
  IconPlayOutline16: (props) => React.createElement('span', props, '▶'),
  IconStopFill16: (props) => React.createElement('span', props, '■'),
}
const modules = { react: React, 'react/jsx-runtime': jsx, 'react-dom': dom, 'react-dom/client': client, '@deepseek-ai/dsh-client-ui-primitives': primitives }
window.mountFixture = async () => {
  document.body.toggleAttribute('data-ds-dark-theme', theme === 'dark')
  for (const name of ['startup', 'visual', 'balance', 'dock', 'speech']) {
    const definition = definitions.get(`dsh-fairy-${name}`)
    const exported = definition.factory((id) => {
      if (!(id in modules)) throw new Error(`测试宿主尚未提供模块 ${id}`)
      return modules[id]
    })
    ;(exported.default ?? exported).apply(ctx)
  }
  // 两种工厂的解析耗时不同，统一从配置就绪态开始对照；加载态留在独立矩阵。
  if (document.documentElement.getAttribute('data-dsh-fairy-mode') !== 'hdd') {
    await new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (document.documentElement.getAttribute('data-dsh-fairy-mode') !== 'hdd') return
        observer.disconnect()
        resolve()
      })
      observer.observe(document.documentElement, { attributes: true })
    })
  }
  const roots = []
  for (const { definition, render } of slots) {
    // 主舞台和输入坞需要完整宿主 DOM，留在真实宿主矩阵内验收。
    if (definition.id === 'dsh-fairy-visual-stage' && !window.__FAIRY_AUDIT__) continue
    const target = document.createElement('div')
    target.dataset.fixtureSlot = definition.id
    const parent = definition.id === 'balance-meter' ? document.querySelector('.sidebarCol') : document.querySelector('#content')
    parent.appendChild(target)
    const root = client.createRoot(target)
    root.render(React.createElement(render, { useSession, sessionId: 'empty-chat' }))
    roots.push(root)
  }
  window.disposeFixture = () => {
    // speech 的嵌套 root 先释放，防止其父节点已移除。
    cleanup.reverse().forEach((off) => off())
    roots.forEach((root) => root.unmount())
  }
  document.documentElement.dataset.fixtureMounted = 'true'
}
