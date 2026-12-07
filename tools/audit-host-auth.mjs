import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'

// 独立安装官方运行包，避免向套件引入运行时依赖。
const base = process.env.DSH_AUTH_TEST_MODULES || fileURLToPath(new URL('../.dsh-dev-home/audit-host/node_modules', import.meta.url))
const load = (name) => import(pathToFileURL(path.join(base, '@deepseek-ai', name, 'lib/index.js')))
const { Context } = await load('cordis')
const { default: WebServer } = await load('dsh-host-webserver')
const connection = await load('dsh-client-connection')
const home = await mkdtemp(path.join(tmpdir(), 'fairy-auth-'))
const previous = process.env.DSH_HOME
process.env.DSH_HOME = home
const ctx = new Context()
let record
ctx.provide('credentials', {
  async modifyRecord(_key, update) { const next = await update(record); if (next !== undefined) record = next; return record },
})
try {
  await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await connection.apply(ctx)
  const { apply } = await import(`../packages/dsh-fairy-dock/src/index.js?auth=${Date.now()}`)
  apply(ctx)
  await ctx.inject(['webServer', 'connection'], () => {})
  const origin = ctx.webServer.getOrigin()
  ctx.webServer.register({ kind: 'exact', path: '/', handler(req, res) {
    if (ctx.connection.authorizeIndex(req, res)) { res.writeHead(200); res.end('authenticated') }
  } })
  const routes = ['/browser-dock/state', '/browser-dock/frame?revision=1', '/browser-dock/events', '/browser-dock/control']
  for (const route of routes) {
    const response = await fetch(`${origin}${route}`)
    assert.equal(response.status, 401, route)
    assert.doesNotMatch(await response.text(), /"token"|"tabs"/)
  }
  const login = await fetch(ctx.connection.authenticatedUrl(origin), { redirect: 'manual' })
  assert.equal(login.status, 303)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  for (const route of routes) {
    const response = await fetch(`${origin}${route}`, { headers: { cookie, Origin: 'https://foreign.example' } })
    assert.equal(response.status, 403, route)
  }
  const state = await fetch(`${origin}/browser-dock/state`, { headers: { cookie, Origin: origin } })
  assert.equal(state.status, 200)
  const value = await state.json()
  assert.match(value.token, /^[a-f0-9]{64}$/)
  const frame = await fetch(`${origin}/browser-dock/frame?revision=1`, { headers: { cookie } })
  assert.equal(frame.status, 404)
  const control = await fetch(`${origin}/browser-dock/control`, { method: 'POST', headers: { cookie }, body: JSON.stringify({ token: 'wrong', action: 'close' }) })
  assert.equal(control.status, 403)
  const result = { recordedAt: new Date().toISOString(), host: '官方Cordis+WebServer+Connection@0.2.2-rc.5', routes, anonymous: 401, foreignOrigin: 403, authenticatedState: 200, missingFrame: 404, wrongControlToken: 403 }
  await writeFile(new URL('../audit/auth-verification.json', import.meta.url), JSON.stringify(result, null, 2) + '\n')
  console.log('PASS 官方宿主：四条路由未登录401、跨Origin403、有效cookie状态200、错误控制token403')
} finally {
  await ctx.fiber.dispose()
  if (previous === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previous
  await rm(home, { recursive: true, force: true })
}
