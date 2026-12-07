import assert from 'node:assert/strict'
import http from 'node:http'
import path from 'node:path'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { rollup } from 'rollup'
import { nodeResolve } from '@rollup/plugin-node-resolve'
import commonjs from '@rollup/plugin-commonjs'
import ts from 'typescript'
import { chromium } from 'playwright-core'

const root = path.resolve(fileURLToPath(import.meta.url), '../..')
const output = path.join(root, 'audit/browser')
await mkdir(output, { recursive: true })
async function build(entry) {
  const bundle = await rollup({ input: path.join(root, entry), plugins: [
    { name: 'audit-ts', transform(code, id) { if (/\.tsx?$/.test(id)) return ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText } },
    nodeResolve({ browser: true, extensions: ['.js', '.mjs', '.ts', '.tsx'] }), commonjs(),
  ] })
  const generated = await bundle.generate({ format: 'iife' })
  await bundle.close()
  return generated.output[0].code
}
const names = ['startup', 'visual', 'balance', 'dock', 'speech'].map((name) => `dsh-fairy-${name}`)
const scripts = new Map()
for (const name of names) scripts.set(`/${name}.js`, await readFile(path.join(root, 'packages', name, 'lib/client.js')))
scripts.set('/host.js', await build('tools/refactor/browser-host.mjs'))
scripts.set('/helpers.js', await build('tools/refactor/audit-helpers.ts'))
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;font-family:Arial}.frame{display:flex;min-height:900px}.sidebarCol{width:280px}#content{flex:1;padding:24px;min-width:0}
[data-slot="main.conversation"]{height:500px}[data-phase="hero"]{height:450px}[data-composer-card]{min-height:100px}
</style></head><body><div id="root"><div class="frame" data-slot="root">
<aside class="sidebarCol" data-slot="sidebar"><div data-slot="sidebar.brand.mark"></div><div role="tree" aria-label="Sessions"></div></aside>
<main id="content"><section data-slot="main.conversation"><div data-phase="hero"><h1>Explore new horizons</h1>
<div data-conversation-scroll><div data-chat-flow></div></div><div data-composer-seat><div id="audit-composer-stack"><div id="audit-bar-root"><div data-composer-card="true">
<div data-input-scroll><div contenteditable="true" data-composer-input data-phase="plain"></div><div data-composer-placeholder>Ask anything</div></div>
<button aria-label="Send message">Send</button></div></div><div id="audit-chrome"></div><div id="audit-workspace"><button aria-label="Choose workspace">/workspace-a</button><span><button>Agent</button></span></div>
</div></div></div></section></main><div data-slot="shell.overlay"></div>
</div></div><script src="/host.js"></script><script src="/helpers.js"></script>
${names.map((name) => `<script src="/${name}.js"></script>`).join('')}<script>mountFixture().catch(console.error)</script></body></html>`
const server = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': scripts.has(req.url) ? 'text/javascript' : 'text/html' }); res.end(scripts.get(req.url) ?? html) })
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
const results = []
try {
  for (const motion of ['reduce', 'no-preference']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: motion })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(String(error)))
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
    await page.addInitScript(() => {
      window.__FAIRY_AUDIT__ = true
      window.process = { env: { NODE_ENV: 'production' } }
      window.EventSource = undefined
      localStorage.setItem('dsh.fairy.frontend', JSON.stringify({ default: 'modern' }))
      window.auditAudio = { rates: [], starts: 0 }
      const NativeAudio = window.AudioContext
      window.AudioContext = class extends NativeAudio {
        createBuffer(channels, frames, rate) { window.auditAudio.rates.push(rate); return super.createBuffer(channels, frames, rate) }
        createBufferSource() {
          const source = super.createBufferSource(), start = source.start.bind(source)
          source.start = (...args) => { window.auditAudio.starts++; return start(...args) }
          return source
        }
      }
    })
    let holdPreview = false, heldPreview
    const settings = { 'fairy-visual': { enabled: true, theme: 'dark', mascotVisible: true, mascotScale: 1, mascotAnimationSpeed: 1, powerMode: 'normal' }, 'fairy-identity': {}, 'fairy-persona': {} }
    await page.route('**/*', async (route) => {
      const req = route.request(), url = new URL(req.url())
      if (url.pathname === '/' || url.pathname.endsWith('.js')) return route.continue()
      if (url.pathname === '/fairy-voice/tts') {
        if (holdPreview) { heldPreview = route; return }
        return route.fulfill({ headers: { 'content-type': 'audio/pcm', 'x-fairy-sample-rate': '24000' }, body: Buffer.alloc(4800) })
      }
      let payload = { ok: true, available: false }
      if (url.pathname === '/dsh-fairy/settings') {
        const ns = url.searchParams.get('ns')
        if (req.method() === 'PUT') Object.assign(settings[ns], JSON.parse(req.postData()).value)
        payload = { ok: true, value: settings[ns] }
      } else if (url.pathname === '/fairy-voice/config') payload = { ok: true, value: { protocol: 'gpt-sovits', ttsUrl: '', promptText: '', apiKeySet: true } }
      else if (url.pathname === '/fairy-voice/config/update') payload = { ok: true, value: { protocol: 'gpt-sovits', ttsUrl: 'stored', promptText: 'stored' } }
      else if (url.pathname === '/dsh-fairy/persona/corpus') payload = { ok: true, value: [{ id: 'good', bytes: 10 }, { id: 'bad', bytes: 10 }] }
      else if (url.pathname === '/dsh-fairy/persona/corpus/file') {
        if (url.searchParams.get('id') === 'bad') return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"failed"}' })
        payload = { ok: true, value: { text: 'Good corpus' } }
      }
      else if (url.pathname === '/balance-meter') payload = { requestStatus: 'ok', balance: { is_available: true, balance_infos: [{ currency: 'CNY', total_balance: '42.50' }] }, todayTokens: 12, todayCost: 0.012, pricing: {} }
      else if (url.pathname === '/browser-dock/state') payload = { active: false, revision: 0 }
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(payload) })
    })
    await page.goto(`http://127.0.0.1:${server.address().port}`)
    await page.locator('[data-fixture-mounted=true]').waitFor({ state: 'attached', timeout: 10000 }).catch((error) => { console.error(errors); throw error })
    await page.locator('.dsh-fairy-stage [data-dsh-fairy-mascot-root]').waitFor({ state: 'attached' })
    // 直接使用真实TS模块创建控件，验证键盘状态、恢复和选择器结果。
    const helpers = await page.evaluate(() => {
      const { speed, createPlaceholderProjection, adapter } = window.fairyAuditHelpers
      const host = document.createElement('div'); document.body.append(host)
      window.auditSpeed = speed.createMascotAnimationSpeedBase(host)
      let scaleValue = 1
      window.auditScale = window.fairyAuditHelpers.scale.createMascotScaleBase(host, { getSnapshot: () => ({ settings: { mascotScale: scaleValue } }), set(_field, value) { scaleValue = value; return Promise.resolve() } })
      const editor = document.createElement('div'); editor.contentEditable = 'true'
      const placeholder = document.createElement('div'); placeholder.dataset.composerPlaceholder = ''; placeholder.textContent = 'Original'
      const box = document.createElement('div'); box.append(editor, placeholder); document.body.append(box)
      const projection = createPlaceholderProjection(); projection.set(editor, 'Fairy'); const applied = placeholder.textContent
      projection.restore(); const restored = placeholder.textContent
      const targets = adapter.hddScrollTargets(document).map((item) => item.element ?? item.node ?? item.target)
      return { applied, restored, rootBound: targets.some((target) => target?.matches('[data-slot="main.conversation"]')) }
    })
    assert.deepEqual(helpers, { applied: 'Fairy', restored: 'Original', rootBound: false })
    await page.waitForFunction(() => document.querySelector('h1').classList.contains('dsh-fairy-hero-native-headline-hidden'))
    assert.notEqual(await page.locator('[data-slot="main.conversation"] [data-composer-placeholder]').textContent(), 'Ask anything')
    const meter = page.locator('[data-fixture-slot="balance-meter"]')
    await meter.getByText('今日电量', { exact: true }).waitFor()
    await page.evaluate(() => document.documentElement.removeAttribute('data-dsh-fairy-mode'))
    await meter.getByText('今日token', { exact: true }).waitFor()
    await page.evaluate(() => document.documentElement.setAttribute('data-dsh-fairy-mode', 'hdd'))
    await meter.getByText('今日电量', { exact: true }).waitFor()
    const tts = page.locator('.dsh-fairy-card').filter({ has: page.getByRole('heading', { name: '语音服务（TTS）', exact: true }) })
    await tts.getByText('连接与鉴权', { exact: true }).click()
    await tts.getByLabel('合成端点', { exact: true }).fill('http://127.0.0.1:9999/unsaved')
    await tts.getByLabel('参考音频提示文本（GPT-SoVITS）', { exact: true }).fill('未保存提示文本')
    await tts.getByRole('button', { name: '清除 API Key', exact: true }).click()
    await tts.getByText('已清除 API Key', { exact: true }).waitFor()
    assert.equal(await tts.getByLabel('合成端点', { exact: true }).inputValue(), 'http://127.0.0.1:9999/unsaved')
    assert.equal(await tts.locator('textarea').inputValue(), '未保存提示文本')
    await tts.getByRole('button', { name: '试听', exact: true }).click()
    await tts.getByText('已播放试听', { exact: true }).waitFor()
    const audio = await page.evaluate(() => window.auditAudio)
    assert.deepEqual(audio, { rates: [24000], starts: 1 })
    const persona = page.locator('.dsh-fairy-card').filter({ has: page.getByRole('heading', { name: 'Fairy 人设', exact: true }) })
    await persona.locator('summary').click()
    await persona.getByRole('button', { name: '全部插入（2 份）', exact: true }).click()
    await persona.getByText(/已插入 1 份语料.*失败 1 份：bad/).waitFor()
    assert.match(await persona.locator('textarea').inputValue(), /Good corpus/)
    const chibi = await page.evaluate(async () => {
      const own = document.createElement('div'); own.className = 're-effort'
      const native = document.createElement('div'); native.className = 're-effort is-chibi'
      document.body.append(own, native)
      const projection = window.fairyAuditHelpers.createDocumentModeProjection()
      projection.syncDocumentMode({ enabled: true, chibiThumb: true })
      const enabled = own.classList.contains('is-chibi')
      projection.syncDocumentMode({ enabled: true, chibiThumb: false })
      const disabled = !own.classList.contains('is-chibi')
      projection.dispose()
      own.classList.remove('is-chibi')
      const late = document.createElement('div'); late.className = 're-effort'; document.body.append(late)
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const result = { enabled, disabled, nativePreserved: native.classList.contains('is-chibi'), lateUntouched: !late.classList.contains('is-chibi'), rootCleared: !document.documentElement.hasAttribute('data-dsh-fairy-chibi-thumb') }
      own.remove(); native.remove(); late.remove(); return result
    })
    assert.deepEqual(chibi, { enabled: true, disabled: true, nativePreserved: true, lateUntouched: true, rootCleared: true })
    const slider = page.getByRole('slider', { name: 'Fairy 动画速度' }).last()
    await slider.press('Home')
    assert.equal(await slider.getAttribute('aria-valuetext'), '0.7 倍速')
    await slider.press('End')
    assert.equal(await slider.getAttribute('aria-valuenow'), '2')
    await slider.press('ArrowLeft')
    assert.equal(await slider.getAttribute('aria-valuetext'), '1 倍速')
    const focused = await slider.evaluate((node) => ({ focused: node === document.activeElement, outline: getComputedStyle(node).outlineStyle }))
    assert.equal(focused.focused, true)
    assert.notEqual(focused.outline, 'none')
    const scale = page.getByRole('slider', { name: 'Fairy 眼睛大小', exact: true }).last()
    await scale.press('ArrowLeft')
    const scaleFocus = await scale.evaluate((node) => getComputedStyle(node.closest('[data-dsh-fairy-mascot-scale-base]')).outlineStyle)
    assert.notEqual(scaleFocus, 'none')
    const contrasts = await page.evaluate(() => {
      const root = document.documentElement, previous = root.getAttribute('data-dsh-fairy-theme')
      const text = document.querySelector('.dsh-fairy-mark-sub')
      const linear = (v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }
      const luminance = (color) => color.map(linear).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
      const results = []
      for (const [theme, background] of [['dark', [48, 53, 58]], ['light', [244, 245, 246]]]) {
        root.setAttribute('data-dsh-fairy-theme', theme)
        const color = getComputedStyle(text).color.match(/[\d.]+/g).map(Number)
        const a = luminance(color.slice(0, 3)), b = luminance(background)
        results.push({ theme, foreground: color, background, opacity: getComputedStyle(text.parentElement).opacity, contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) })
      }
      root.setAttribute('data-dsh-fairy-theme', previous)
      return results
    })
    for (const result of contrasts) { assert.ok(result.contrast >= 4.5); assert.equal(result.opacity, '1') }
    const eye = page.locator('.dsh-fairy-stage [data-dsh-fairy-mascot-root]')
    await page.locator('#audit-workspace[data-dsh-fairy-composer-workspace=true]').waitFor({ state: 'attached' })
    await page.evaluate(() => document.querySelector('#audit-workspace').remove())
    await page.locator('[data-dsh-fairy-composer-workspace-projection=true]').waitFor({ state: 'attached' })
    await page.evaluate(() => window.auditSelectSession('next-chat'))
    await page.locator('[data-dsh-fairy-composer-workspace-projection=true]').waitFor({ state: 'detached' })
    if (motion === 'reduce') {
      const before = await eye.innerHTML()
      await page.waitForTimeout(120)
      assert.equal(await eye.innerHTML(), before, '减动模式下眼球仍在逐帧改变')
      assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getComputedTiming().duration > 0).length), 0)
    } else {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.waitForTimeout(50)
      const before = await eye.innerHTML()
      await page.waitForTimeout(120)
      assert.equal(await eye.innerHTML(), before, '动态减动切换未停止眼球')
      await page.emulateMedia({ reducedMotion: 'no-preference' })
    }
    await page.evaluate(() => { const nav = document.createElement('a'); nav.id = 'audit-route'; nav.setAttribute('aria-current', 'page'); document.body.append(nav) })
    await page.waitForFunction(() => document.querySelector('.dsh-fairy-stage').getAttribute('data-fairy-route-hidden') === 'true')
    const paused = await eye.innerHTML()
    await page.waitForTimeout(120)
    assert.equal(await eye.innerHTML(), paused, '非会话路由眼球仍逐帧改变')
    await page.evaluate(() => document.querySelector('#audit-route').remove())
    await page.waitForFunction(() => !document.querySelector('.dsh-fairy-stage').hasAttribute('data-fairy-route-hidden'))
    await page.screenshot({ path: path.join(output, `${motion}.png`), fullPage: true })
    holdPreview = true
    await tts.getByRole('button', { name: '试听', exact: true }).click()
    await page.waitForTimeout(30)
    assert.ok(heldPreview, '未发出试听请求')
    await page.evaluate(() => { window.auditSpeed.dispose(); window.auditScale.dispose(); window.disposeFixture() })
    await heldPreview.fulfill({ headers: { 'content-type': 'audio/pcm', 'x-fairy-sample-rate': '24000' }, body: Buffer.alloc(4800) }).catch(() => {})
    await page.waitForTimeout(50)
    assert.equal(await page.locator('.dsh-fairy-stage [data-dsh-fairy-mascot-root]').count(), 0)
    assert.equal(await page.evaluate(() => window.auditAudio.starts), 1, '卸载后晚到试听仍启动播放')
    assert.deepEqual(errors, ['Failed to load resource: the server responded with a status of 500 (Internal Server Error)'])
    results.push({ motion, helpers, audio, latePreview: 'passed', workspaceSwitch: 'passed', englishHero: 'passed', modeLabel: 'passed', credentialDraft: 'passed', partialCorpusFailure: 'passed', chibi, contrasts, keyboard: 'passed', focus: focused, scaleFocus, routePause: 'passed', disposal: 'passed', expectedNetworkErrors: errors, screenshot: `${motion}.png` })
    console.log(`PASS 浏览器 ${motion}：占位恢复、键盘滑块、焦点、路由暂停与卸载`)
    await context.close()
  }
  await writeFile(path.join(output, 'results.json'), JSON.stringify({ recordedAt: new Date().toISOString(), host: 'mock', browser: browser.version(), bundleHashes: Object.fromEntries(names.map((name) => [name, createHash('sha256').update(scripts.get(`/${name}.js`)).digest('hex')])), results }, null, 2) + '\n')
} finally { await browser.close(); await new Promise((resolve) => server.close(resolve)) }
