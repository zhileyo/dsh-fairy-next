import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import ts from 'typescript';
import { createHash } from 'node:crypto';

// 使用真实宿主；更新安装分支替换服务响应，避免测试期间下载并安装 npm 版本。
const log = process.argv[2] ? '' : await readFile('/tmp/fairy-zzz-host.log', 'utf8');
const url = process.argv[2] || log.match(/dsh web: (http[^\s]+)/)?.[1];
if (!url) throw new Error('隔离宿主尚未输出地址');
const out = new URL('../../audit/zzz/', import.meta.url);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
const report = { host: '@deepseek-ai/dsh@0.2.2-rc.5', browser: browser.version(), performance: {}, themes: [], updates: {}, errors };
report.bundleSha256 = createHash('sha256').update(await readFile(new URL('../../packages/dsh-fairy-visual/lib/client.js', import.meta.url))).digest('hex');
const sample = () => page.evaluate(async () => {
  const root = document.querySelector('[data-dsh-fairy-mascot-root]');
  let writes = 0;
  const observer = new MutationObserver(records => { writes += records.filter(r => r.attributeName === 'style').length; });
  observer.observe(root, { subtree: true, attributes: true, attributeFilter: ['style'] });
  const started = performance.now();
  await new Promise(resolve => setTimeout(resolve, 3000));
  observer.disconnect();
  return { writes, durationMs: performance.now() - started, state: root.getAttribute('data-state'),
    suspended: root.getAttribute('data-visual-suspended'), lowPower: root.hasAttribute('data-low-power') };
});
const setVisual = async patch => {
  await page.evaluate(async patch => {
    for (const [field, value] of Object.entries(patch)) await globalThis.__dshFairyController.set(field, value);
  }, patch);
  await page.waitForTimeout(500);
};
const skipOnboarding = async () => {
  await page.locator('[data-slot="settings.launcher"]').waitFor();
  await page.waitForTimeout(1500);
  const next = page.getByRole('button', { name: '继续', exact: true });
  if (await next.isVisible()) await next.click();
  const add = page.getByRole('button', { name: '添加 API Key', exact: true });
  if (await add.isVisible()) {
    await add.click();
    await page.getByRole('button', { name: '稍后配置', exact: true }).click();
  }
};
const openSettings = async () => {
  await page.locator('[data-slot="settings.launcher"] button[aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: /设置/ }).click();
  await page.getByRole('button', { name: 'Fairy 控制台', exact: true }).click();
};
try {
  await page.addInitScript(() => {
    localStorage.setItem('dsh.fairy.frontend', JSON.stringify({ default: 'modern' }));
    localStorage.setItem('dsh-fairy:debug', '1');
  });
  await page.goto(url);
  await skipOnboarding();
  await setVisual({ enabled: true, mascotVisible: true, powerMode: 'low-power', theme: 'dark' });
  await page.locator('[data-dsh-fairy-mascot-root]').waitFor();
  await page.waitForFunction(() => !document.querySelector('.dsh-fairy-stage')?.hasAttribute('data-fairy-route-hidden'));
  report.performance.lowPower = await sample();
  const before = JSON.parse(await readFile(new URL('before.json', out), 'utf8'));
  report.performance.before = before.sample;
  report.performance.reduction = 1 - report.performance.lowPower.writes / before.sample.writes;
  assert(report.performance.lowPower.writes < before.sample.writes * .5, '低功耗写入应明显减少');
  await setVisual({ powerMode: 'normal' });
  report.performance.normal = await sample();
  assert(report.performance.normal.writes > report.performance.lowPower.writes * 2);
  // 状态夹具验证思考眼睑也跟随同一帧预算，不调用模型产生费用。
  await page.evaluate(() => {
    const controller = globalThis.__dshFairyController;
    controller.state = { ...controller.state, activity: 'thinking' };
    controller.emit();
  });
  await page.waitForFunction(() => document.querySelector('[data-dsh-fairy-mascot-root]')?.getAttribute('data-state') === 'thinking');
  await page.waitForTimeout(500);
  report.performance.thinkingNormal = await sample();
  await setVisual({ powerMode: 'low-power' });
  await page.waitForTimeout(500);
  report.performance.thinkingLowPower = await sample();
  assert(report.performance.thinkingLowPower.writes < report.performance.thinkingNormal.writes * .5);
  await page.evaluate(() => {
    const controller = globalThis.__dshFairyController;
    controller.state = { ...controller.state, activity: 'normal' };
    controller.emit();
  });
  await setVisual({ powerMode: 'normal' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(500);
  report.performance.reducedMotion = await sample();
  assert.equal(report.performance.reducedMotion.writes, 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForTimeout(500);
  await openSettings();
  await page.waitForFunction(() => document.querySelector('.dsh-fairy-stage')?.hasAttribute('data-fairy-route-hidden'));
  report.modal = { hidden: true, during: await sample() };
  assert.equal(report.modal.during.writes, 0);
  const hub = page.locator('.dsh-fairy-settings');
  report.tabs = await hub.getByRole('tab').allTextContents();
  assert.deepEqual(report.tabs, ['通用配置', 'Fairy 人设', '语音服务']);
  const nativeMessage = hub.locator('.dsh-fairy-row').filter({ hasText: '插件更新' }).locator('.dsh-fairy-row-hint');
  await page.getByRole('button', { name: '检查 Fairy 更新' }).waitFor();
  await page.waitForFunction(() => !document.querySelector('[aria-label="检查 Fairy 更新"]')?.disabled, null, { timeout: 20000 });
  report.updates.realService = await nativeMessage.innerText();
  await page.screenshot({ path: new URL('settings.png', out).pathname });

  for (const host of ['light', 'dark']) {
    await page.evaluate(host => globalThis.__dshFairyCtx.get('theme').setTheme(host), host);
    await page.waitForFunction(host => document.body.hasAttribute('data-ds-dark-theme') === (host === 'dark'), host);
    for (const fairy of ['light', 'dark']) {
      await setVisual({ theme: fairy });
      const tokens = await page.evaluate(() => {
        const style = getComputedStyle(document.body);
        const values = {};
        for (const name of [...style]) if (/^--dsw-(alias|specific)-/.test(name)) values[name] = style.getPropertyValue(name).trim();
        const row = getComputedStyle(document.querySelector('.dsh-fairy-row-title'));
        const body = getComputedStyle(document.body);
        return { values, font: row.fontFamily, bodyFont: body.fontFamily, fallbackCount: document.querySelectorAll('[data-dsh-fairy-theme-fallbacks]').length };
      });
      assert.equal(tokens.fallbackCount, 1);
      assert.equal(tokens.font, tokens.bodyFont);
      report.themes.push({ host, fairy, ...tokens });
      await page.screenshot({ path: new URL(`${host}-${fairy}.png`, out).pathname });
    }
  }
  for (const fairy of ['light', 'dark']) {
    const [first, second] = report.themes.filter(item => item.fairy === fairy);
    assert.deepEqual(first.values, second.values, `Fairy ${fairy} 不应受宿主主题干扰`);
  }
  await page.setViewportSize({ width: 480, height: 900 });
  await page.screenshot({ path: new URL('narrow.png', out).pathname });
  report.narrow = await hub.evaluate(element => ({ width: element.getBoundingClientRect().width, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }));
  assert(report.narrow.scrollWidth <= report.narrow.clientWidth + 1);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.dsh-fairy-stage')?.hasAttribute('data-fairy-route-hidden'));
  await page.waitForTimeout(500);
  report.modal.after = await sample();
  assert(report.modal.after.writes > 0);

  // 在真实设置页驱动同一更新控制器；安装响应为夹具，不执行真实安装。
  await page.route('https://registry.npmjs.org/dsh-fairy-next/0.1.6', route => route.fulfill({ json: { updateNotes: ['退出守护与低功耗优化'] } }));
  await page.evaluate(async () => {
    globalThis.__zzzCalls = [];
    const manager = {};
    manager.listVersions = async name => {
      globalThis.__zzzCalls.push({ operation: 'list', name });
      await new Promise(resolve => setTimeout(resolve, 250));
      return { ok: true, value: { status: 'listed', installed: '0.1.5', registry: '',
        versions: [{ version: '0.1.6', bundle: true, prerelease: false }] } };
    };
    manager.updateBundle = async (name, version, options) => {
      globalThis.__zzzCalls.push({ operation: 'update', name, version, requestId: options.requestId });
      await new Promise(resolve => setTimeout(resolve, 250));
      return { ok: true, value: { result: { application: 'restart-required' } } };
    };
    globalThis.__dshFairyUpdates.detach();
    await globalThis.__dshFairyUpdates.attach(manager);
  });
  await openSettings();
  await page.getByRole('button', { name: '检查 Fairy 更新' }).click();
  await page.getByRole('button', { name: '更新到 0.1.6', exact: true }).waitFor();
  await hub.getByText('退出守护与低功耗优化', { exact: true }).waitFor();
  await page.getByRole('button', { name: '更新到 0.1.6', exact: true }).click();
  await hub.getByText(/更新已安装，请重启/).waitFor();
  report.updates.fixtureCalls = await page.evaluate(() => globalThis.__zzzCalls);
  assert(report.updates.fixtureCalls.every(call => call.name === 'dsh-fairy-next'));
  await page.screenshot({ path: new URL('update-result.png', out).pathname });

  const source = await readFile(new URL('../../packages/dsh-fairy-visual/src/client/plugin-updates.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  report.updates.hmr = await page.evaluate(async code => {
    const exports = {};
    new Function('exports', code)(exports);
    const controller = exports.createPluginUpdates({ fetchImpl: null });
    await controller.attach({});
    const result = controller.getSnapshot();
    controller.dispose();
    return result;
  }, code);
  assert.match(report.updates.hmr.message, /重启/);
  await page.evaluate(async () => {
    globalThis.__dshFairyUpdates.detach();
    localStorage.removeItem('dsh-fairy:bundle-update');
    await globalThis.__dshFairyUpdates.attach({ listVersions: async () => { throw new Error('测试网络失败'); } });
  });
  await page.getByRole('button', { name: '检查 Fairy 更新' }).click();
  await nativeMessage.filter({ hasText: '测试网络失败' }).waitFor();
  report.updates.networkFailure = true;
  assert.deepEqual(errors, []);
  report.status = 'passed';
} finally {
  await page.evaluate(() => {
    localStorage.removeItem('dsh-fairy:bundle-update');
  }).catch(() => {});
  await writeFile(new URL('results.json', out), JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(JSON.stringify({ status: report.status, performance: report.performance, themes: report.themes.length, updates: report.updates, errors }));
