import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { GPT_REVISION } from '../../packages/dsh-fairy-speech/lib/server/gpt-sovits-deploy.js';
import { createTtsDeployment } from '../../packages/dsh-fairy-speech/lib/server/tts-deploy.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(join(root, 'package.json'));
const { rollup } = require('rollup');
const { nodeResolve } = require('@rollup/plugin-node-resolve');
const commonjs = require('@rollup/plugin-commonjs');
const { chromium } = require('playwright-core');
const home = await mkdtemp(join(tmpdir(), 'fairy-deploy-browser-'));
process.env.DSH_HOME = home;
let browser, server, handlers;
const deployment = createTtsDeployment({
  home,
  spawnImpl: (_command, args, options) => {
    const port = Number(args[args.indexOf('-p') + 1]);
    const script = args.includes('--version') ? '' : `require('http').createServer((q,s)=>{if(q.url==='/openapi.json'){s.setHeader('content-type','application/json');s.end(JSON.stringify({paths:{'/tts':{post:{}}}}))}else if(q.url==='/docs'){s.end('API')}else{s.setHeader('content-type','audio/pcm');s.end(Buffer.alloc(6400))}}).listen(${port},'127.0.0.1')`;
    return spawn(process.execPath, ['-e', script], options);
  },
});
try {
  const speech = await import(`${root}/packages/dsh-fairy-speech/lib/index.js`);
  handlers = speech.createFairyVoiceHandlers({ deployment });
  const routes = {
    '/fairy-voice/deployment': handlers.deployment,
    '/fairy-voice/config': handlers.ttsConfig,
    '/fairy-voice/config/update': handlers.ttsConfigUpdate,
    '/fairy-voice/status': handlers.status,
    '/fairy-voice/reference': handlers.ttsReference,
    '/fairy-voice/tts': handlers.tts,
  };
  const bundle = await rollup({ input: join(root, 'tools/refactor/browser-host.mjs'), plugins: [nodeResolve({ browser: true }), commonjs()] });
  const generated = await bundle.generate({ format: 'iife' });
  await bundle.close();
  const names = ['startup', 'visual', 'balance', 'dock', 'speech'].map((name) => `dsh-fairy-${name}`);
  const files = new Map([['/host.js', generated.output[0].code]]);
  for (const name of names) files.set(`/${name}.js`, await readFile(join(root, 'packages', name, 'lib/client.js'), 'utf8'));
  const themeRoot = join(root, 'node_modules/@deepseek-ai/dsh-client-ui-theme/src/styles');
  const themeCss = `${await readFile(join(themeRoot, 'base.css'), 'utf8')}\n${await readFile(join(themeRoot, 'design-platform.css'), 'utf8')}`;
  const html = `<html><head><style>${themeCss}
body{margin:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family)}#content{max-width:564px;padding:24px;margin:auto}.sidebarCol{display:none}</style></head><body data-ds-dark-theme><div class="frame"><aside class="sidebarCol"></aside><main id="content"></main></div><script src="/host.js"></script>${names.map((name) => `<script src="/${name}.js"></script>`).join('')}<script>mountFixture().catch(console.error)</script></body></html>`;
  server = http.createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (routes[path]) return routes[path](req, res);
    if (files.has(path)) { res.setHeader('content-type', 'text/javascript; charset=utf-8'); return res.end(files.get(path)); }
    if (path === '/') { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end(html); }
    let value = { ok: true, available: false };
    if (path === '/dsh-fairy/settings') value = { ok: true, value: { enabled: true, theme: 'dark', mascotVisible: false } };
    if (path === '/browser-dock/state') value = { active: false, revision: 0 };
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(value));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.addInitScript(() => {
    window.process = { env: { NODE_ENV: 'production' } };
    localStorage.setItem('dsh.fairy.frontend', JSON.stringify({ default: 'modern' }));
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole('tab', { name: '语音服务', exact: true }).click();
  const card = page.getByRole('tabpanel', { name: '语音服务', exact: true }).locator('.dsh-fairy-card');
  const deploy = card.getByRole('button', { name: '一键部署', exact: true });
  await deploy.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((node) => node.textContent === '一键部署' && !node.disabled));
  assert.equal(await card.getByText(/Qwen|部署引擎/).count(), 0);
  // 仅替代模型进程；界面和部署、配置、试听路由均执行实际代码。
  const engineRoot = join(home, 'fairy-voice/runtime/gpt-sovits', GPT_REVISION);
  await mkdir(engineRoot, { recursive: true });
  await writeFile(join(engineRoot, 'installed.json'), '{}');
  await deploy.click();
  await card.getByRole('button', { name: '停止服务', exact: true }).waitFor();
  await card.getByText('GPT-SoVITS 已启动并自动对接', { exact: false }).waitFor();
  const clip = Buffer.alloc(44 + 16000);
  clip.write('RIFF'); clip.writeUInt32LE(clip.length - 8, 4); clip.write('WAVEfmt ', 8);
  clip.writeUInt32LE(16, 16); clip.writeUInt16LE(1, 20); clip.writeUInt16LE(1, 22);
  clip.writeUInt32LE(16000, 24); clip.writeUInt32LE(32000, 28); clip.writeUInt16LE(2, 32); clip.writeUInt16LE(16, 34);
  clip.write('data', 36); clip.writeUInt32LE(16000, 40);
  await card.locator('textarea').fill('这是参考音频的原文。');
  await card.locator('input[type=file]').setInputFiles({ name: 'reference.wav', mimeType: 'audio/wav', buffer: clip });
  await card.getByText('已上传 reference.wav', { exact: true }).waitFor();
  const beforePreview = await readFile(join(home, 'fairy-voice/tts-config.json'), 'utf8');
  const audition = page.waitForResponse((response) => response.url().endsWith('/fairy-voice/tts'));
  await card.getByRole('button', { name: '试听', exact: true }).click();
  const audioResponse = await audition;
  assert.equal((await audioResponse.allHeaders())['x-fairy-sample-rate'], '32000');
  await card.getByText('已播放试听', { exact: true }).waitFor();
  assert.equal(await readFile(join(home, 'fairy-voice/tts-config.json'), 'utf8'), beforePreview);
  await card.getByRole('button', { name: '保存', exact: true }).click();
  await card.getByText('已保存', { exact: false }).first().waitFor();
  const saved = JSON.parse(await readFile(join(home, 'fairy-voice/tts-config.json'), 'utf8'));
  assert.equal(saved.protocol, 'gpt-sovits');
  assert.equal(saved.referenceAudio, 'reference.wav');
  assert.equal(saved.promptText, '这是参考音频的原文。');
  assert.equal(saved.rawSampleRate, 32000);
  await card.getByRole('button', { name: '停止服务', exact: true }).click();
  await card.getByRole('button', { name: '启动服务', exact: true }).click();
  await card.getByText('GPT-SoVITS 已启动并自动对接', { exact: false }).waitFor();
  await page.setViewportSize({ width: 390, height: 900 });
  assert.equal(await card.getByText(/Qwen|部署引擎/).count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await card.getByRole('button', { name: '云端 API', exact: true }).click();
  assert.equal(await card.getByLabel('模型', { exact: true }).count(), 1);
  assert.equal(await card.getByLabel('音色 ID', { exact: true }).count(), 1);
  await card.getByRole('button', { name: '本地部署', exact: true }).click();
  await card.getByRole('button', { name: '停止服务', exact: true }).waitFor();
  await page.screenshot({ path: '/tmp/fairy-deploy-settings.png', fullPage: true });
  assert.deepEqual(errors, []);
  console.log('通过：真实 Chromium 仅保留 GPT、启动/停止/复用、参考素材上传、32kHz 试听且不隐式保存、显式保存、390px 窄屏、本地/云端切换。');
  console.log('边界：React 宿主夹具、替代模型进程；真实模型、Windows 实机与付费云端未验。');
} finally {
  await browser?.close();
  handlers?.dispose();
  await deployment.stop();
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(home, { recursive: true, force: true });
}
