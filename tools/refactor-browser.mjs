import assert from 'node:assert/strict'
import http from 'node:http'
import path from 'node:path'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { rollup } from 'rollup'
import { nodeResolve } from '@rollup/plugin-node-resolve'
import commonjs from '@rollup/plugin-commonjs'
import { chromium } from 'playwright-core'

const root = path.resolve(fileURLToPath(import.meta.url), '../..')
const require = createRequire(import.meta.url)
const output = path.join(root, 'docs/refactor/browser')
await mkdir(output, { recursive: true })
const bundle = await rollup({
  input: path.join(root, 'tools/refactor/browser-host.mjs'),
  plugins: [nodeResolve({ browser: true }), commonjs()],
})
const generated = await bundle.generate({ format: 'iife' })
await bundle.close()
const scripts = ['startup', 'visual', 'balance', 'dock', 'speech'].map((name) => `dsh-fairy-${name}`)
const source = new Map()
for (const name of scripts) source.set(`/${name}.js`, await readFile(path.join(root, 'packages', name, 'lib/client.js')))
source.set('/host.js', generated.output[0].code)
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;font-family:Arial,sans-serif}.frame{display:flex;min-height:100vh}.sidebarCol{width:280px;flex-shrink:0}
.frame[data-sidebar-collapsed=true] .sidebarCol{width:56px}#content{flex:1;padding:24px;min-width:0}
</style></head><body><div class="frame"><aside class="sidebarCol"></aside><main id="content"></main></div>
<script src="/host.js"></script>${scripts.map((name) => `<script src="/${name}.js"></script>`).join('')}
<script>mountFixture().catch(error=>console.error(error))</script></body></html>`
const server = http.createServer((request, response) => {
  const value = source.get(request.url)
  response.writeHead(200, { 'Content-Type': value ? 'text/javascript' : 'text/html' })
  response.end(value ?? html)
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const executablePath = process.env.CHROME_PATH || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined)
const browser = await chromium.launch({ executablePath, headless: true, args: ['--disable-gpu', '--force-color-profile=srgb'] })
const results = []
const digest = (value) => createHash('sha256').update(value).digest('hex')
try {
  for (const scenario of [
    { name: 'dark-desktop', theme: 'dark', width: 1440, collapsed: false, motion: 'no-preference' },
    { name: 'light-desktop', theme: 'light', width: 1440, collapsed: false, motion: 'no-preference' },
    { name: 'dark-narrow-collapsed-reduced', theme: 'dark', width: 480, collapsed: true, motion: 'reduce' },
  ]) {
    const variants = []
    for (const mode of ['legacy', 'modern']) {
      const context = await browser.newContext({ viewport: { width: scenario.width, height: 1000 }, deviceScaleFactor: 1, reducedMotion: scenario.motion })
      const page = await context.newPage()
      const errors = []
      const requests = []
      page.on('pageerror', (error) => errors.push(String(error)))
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
      await page.addInitScript(({ mode, scenario }) => {
        window.process = { env: { NODE_ENV: 'production' } }
        window.__FAIRY_THEME__ = scenario.theme
        localStorage.setItem('dsh.fairy.frontend', JSON.stringify({ default: mode }))
        Date.now = () => 1800000000000
        Math.random = () => 0.5
        window.EventSource = undefined
        document.addEventListener('DOMContentLoaded', () => {
          document.querySelector('.frame').setAttribute('data-sidebar-collapsed', String(scenario.collapsed))
        })
      }, { mode, scenario })
      const settings = {
        'fairy-visual': { enabled: true, theme: scenario.theme, mascotVisible: true, mascotScale: 1, mascotAnimationSpeed: 1, powerMode: 'normal' },
        'fairy-identity': {}, 'fairy-persona': {},
      }
      await page.route('**/*', async (route) => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.pathname.endsWith('.js') || url.pathname === '/') return route.continue()
        requests.push({ url: `${url.pathname}${url.search}`, method: request.method(), body: request.postData() })
        let payload = { ok: true, available: false }
        if (url.pathname === '/browser-dock/frame') {
          // 固定测试画面用于比较浏览器渲染，不读取外部页面。
          return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="white"/></svg>' })
        } else if (url.pathname === '/dsh-fairy/settings') {
          const ns = url.searchParams.get('ns')
          if (request.method() === 'PUT') settings[ns] = JSON.parse(request.postData()).value
          payload = { ok: true, namespace: ns, value: settings[ns] ?? {} }
        } else if (url.pathname === '/balance-meter') {
          payload = { balance: { is_available: true, balance_infos: [{ total_balance: '42.50' }] }, todayTokens: 123456, todayCost: 0.012, pricing: { band: 'peak', verifiedDate: '2026-12-02', usdToCnyEstimate: 7 } }
        } else if (url.pathname === '/fairy-voice/config') {
          payload = { ok: true, value: { protocol: 'gpt-sovits', ttsUrl: '', promptText: '' } }
        } else if (url.pathname === '/browser-dock/state') {
          payload = { active: true, revision: 1, token: 'fixture', title: '测试页面', status: 'idle', tabs: [{ index: 0, title: '测试页面', current: true }, { index: 1, title: '第二页' }], takeoverAvailable: true, frameRevision: 1 }
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) })
      })
      await page.goto(`http://127.0.0.1:${server.address().port}/`)
      await page.locator('[data-fixture-mounted=true]').waitFor({ state: 'attached', timeout: 10000 }).catch((error) => {
        console.error({ scenario: scenario.name, mode, errors })
        throw error
      })
      await page.locator('.dsh-fairy-dock').waitFor()
      await page.locator('.dsh-fairy-dock[data-frame-ready=true]').waitFor()
      await page.getByText('HDD 视觉', { exact: true }).waitFor()
      await page.locator('[data-fixture-slot=balance-meter]').getByLabel(/DeepSeek 余额 ¥42.50/).waitFor()
      await page.locator('.dsh-fairy-voice-controls').waitFor()
      await page.getByText('读取中…', { exact: true }).waitFor({ state: 'hidden' })
      const captures = []
      const capture = async (state) => {
        // 等待有限过渡及布局提交，不屏蔽动画、不裁掉比较区域。
        await page.evaluate(async () => {
          await Promise.all(document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => {})))
          // 无穷循环动画取同一时钟帧，仍渲染其真实样式与完整区域。
          for (const animation of document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations === Infinity)) {
            animation.pause()
            await animation.ready
            animation.currentTime = 1000
          }
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        })
        const png = await page.screenshot({ fullPage: true })
        await writeFile(path.join(output, `${scenario.name}-${mode}-${state}.png`), png)
        const html = await page.locator('body').innerHTML()
        await writeFile(path.join(output, `${scenario.name}-${mode}-${state}.html`), html)
        captures.push({ state, sha256: digest(png), dom: html })
      }
      await capture('initial')
      await page.getByRole('button', { name: '固定浏览器 Dock', exact: true }).click()
      assert.equal(await page.locator('.dsh-fairy-dock').getAttribute('data-pinned'), 'true')
      await page.getByRole('separator', { name: '从左下角调整浏览器 Dock 大小' }).press('ArrowLeft')
      await capture('pinned-resized')
      await page.getByRole('button', { name: '最小化浏览器 Dock', exact: true }).click()
      assert.equal(await page.locator('.dsh-fairy-dock').getAttribute('data-minimized'), 'true')
      await capture('minimized')
      await page.getByRole('button', { name: '展开浏览器 Dock', exact: true }).click()
      await page.getByRole('button', { name: '在外部浏览器接管一次', exact: true }).click()
      await page.waitForFunction(() => document.querySelector('.dsh-fairy-dock__handoff')?.textContent !== '正在移交…')
      await page.getByRole('button', { name: '关闭浏览器 Dock 和浏览器', exact: true }).click()
      await page.locator('.dsh-fairy-theme-toggle').click()
      const nextTheme = scenario.theme === 'dark' ? 'light' : 'dark'
      await page.waitForFunction((theme) => document.documentElement.getAttribute('data-dsh-fairy-theme') === theme, nextTheme)
      await page.getByRole('slider', { name: '语音音量', exact: true }).press('ArrowLeft')
      await page.waitForFunction(() => localStorage.getItem('dsh.fairyVoice.volume') === '0.95')
      const persistence = await page.evaluate(() => ({ theme: document.documentElement.getAttribute('data-dsh-fairy-theme'), volume: localStorage.getItem('dsh.fairyVoice.volume') }))
      // 只比对操作请求；轮询次数受浏览器运行速度影响，轮询时序由现有数值测试覆盖。
      variants.push({ mode, captures, errors, persistence, controls: requests.filter((request) => request.method !== 'GET'), getRoutes: [...new Set(requests.filter((request) => request.method === 'GET').map((request) => request.url))].sort() })
      await page.evaluate(() => window.disposeFixture())
      await context.close()
    }
    const [legacy, modern] = variants
    assert.deepEqual(modern.errors, legacy.errors, `${scenario.name}: 新增 console error`)
    assert.deepEqual(modern.errors, [], `${scenario.name}: 测试宿主 console error`)
    assert.deepEqual(modern.controls, legacy.controls, `${scenario.name}: 控制请求差异`)
    assert.deepEqual(modern.persistence, legacy.persistence, `${scenario.name}: 设置或音量保存差异`)
    assert.deepEqual(modern.getRoutes, legacy.getRoutes, `${scenario.name}: 读取路由差异`)
    for (let index = 0; index < modern.captures.length; index++) {
      assert.equal(digest(modern.captures[index].dom), digest(legacy.captures[index].dom), `${scenario.name}/${modern.captures[index].state}: DOM 差异，见 browser/*.html`)
      assert.equal(modern.captures[index].sha256, legacy.captures[index].sha256, `${scenario.name}/${modern.captures[index].state}: PNG 差异`)
    }
    results.push({ ...scenario, snapshots: modern.captures.map(({ state, sha256 }) => ({ state, sha256, changedPixels: 0 })), consoleErrors: modern.errors, controlRequests: modern.controls, persistence: modern.persistence, getRoutes: modern.getRoutes })
    console.log(`PASS ${scenario.name}: 三状态 PNG/DOM 与操作请求一致`)
  }
  await writeFile(path.join(output, 'results.json'), JSON.stringify({
    recordedAt: new Date().toISOString(),
    bundleHashes: Object.fromEntries(scripts.map((name) => [name, digest(source.get(`/${name}.js`))])),
    environment: { browser: browser.version(), react: require('react/package.json').version, host: 'mock', locale: 'zh', animationFrameMs: 1000 },
    results,
    excluded: ['真实宿主 DOM/槽位', '配置加载态', '英文宿主', '吉祥物动画', '输入坞', '真实模型与音频', '实际外部接管', '网络异常矩阵'],
  }, null, 2) + '\n')
} finally {
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
}
