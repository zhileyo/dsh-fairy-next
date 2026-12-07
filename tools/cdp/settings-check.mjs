import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const url = process.argv[2];
if (!url) throw new Error('用法：node tools/cdp/settings-check.mjs <隔离宿主 URL>');
const out = new URL('../../audit/settings/', import.meta.url);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
const briefRequests = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('request', (request) => {
  if (request.url().includes('/fairy-voice/brain/')) briefRequests.push(request.url());
});
await page.addInitScript(() => localStorage.setItem('dsh.fairy.frontend', JSON.stringify({ default: 'modern' })));
try {
  await page.goto(url);
  await page.locator('[data-slot="settings.launcher"]').first().waitFor();
  const previewContinue = page.getByRole('button', { name: '继续', exact: true });
  await previewContinue.waitFor({ timeout: 10000 }).catch(() => {});
  if (await previewContinue.isVisible()) await previewContinue.click();
  await page.locator('[data-slot="settings.launcher"] button[aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: /设置/ }).click();
  await page.locator('[data-slot="settings.section"]').first().waitFor();
  const fairy = page.getByRole('button', { name: 'Fairy 控制台', exact: true });
  await fairy.click();
  const hub = page.locator('.dsh-fairy-settings');
  await hub.waitFor();
  const top = async () => hub.evaluate((element) => {
    for (let parent = element; parent; parent = parent.parentElement) {
      if (parent.scrollHeight > parent.clientHeight) parent.scrollTop = 0;
    }
  });
  const readSettings = (ns) => page.evaluate(async (ns) => {
    const response = await fetch(`/dsh-fairy/settings?ns=${encodeURIComponent(ns)}`);
    return (await response.json()).value;
  }, ns);
  const saveAction = async (action, ns) => {
    const response = page.waitForResponse((value) => value.url().includes(`/dsh-fairy/settings?ns=${ns}`) && value.request().method() === 'PUT');
    await action();
    return (await (await response).json()).value;
  };
  assert.equal(await hub.getByRole('tab').count(), 3);
  const typography = await page.evaluate(() => {
    const style = (selector) => {
      const element = document.querySelector(selector);
      const value = getComputedStyle(element);
      return { family: value.fontFamily, size: value.fontSize, lineHeight: value.lineHeight, color: value.color };
    };
    return { body: style('body'), row: style('.dsh-fairy-row-title'), hint: style('.dsh-fairy-row-hint'), tab: style('.dsh-fairy-settings-tabs button') };
  });
  assert.equal(typography.row.family, typography.body.family);
  assert.equal(typography.row.size, '14px');
  assert.equal(typography.hint.size, '12px');
  const toggleResults = [];
  for (const [title, field, onValue] of [
    ['HDD 外观', 'enabled', true],
    ['日间模式', 'theme', 'light'],
    ['显示 Fairy', 'mascotVisible', true],
    ['低功耗模式', 'powerMode', 'low-power'],
    ['大肥鱼滑块', 'chibiThumb', true],
  ]) {
    const row = hub.locator('.dsh-fairy-row').filter({ has: page.getByText(title, { exact: true }) });
    const toggle = row.locator('input');
    const before = await toggle.isChecked();
    const saved = await saveAction(() => toggle.click(), 'fairy-visual');
    assert.equal(saved[field], before ? (field === 'theme' ? 'dark' : field === 'powerMode' ? 'normal' : false) : onValue);
    await saveAction(() => toggle.click(), 'fairy-visual');
    toggleResults.push({ field, persistedAndRestored: true });
  }
  await top();
  await page.screenshot({ path: new URL('general.png', out).pathname });
  const updateLayout = await hub.locator('.dsh-fairy-update-row').evaluate((element) => {
    const copy = element.querySelector('.dsh-fairy-row-main').getBoundingClientRect();
    const actions = element.querySelector('.dsh-fairy-actions').getBoundingClientRect();
    return { buttonAfterCopy: actions.left >= copy.right, verticalOverlap: actions.top < copy.bottom && actions.bottom > copy.top };
  });
  assert.equal(updateLayout.buttonAfterCopy, true);
  assert.equal(updateLayout.verticalOverlap, true);
  await hub.getByRole('tab', { name: 'Fairy 人设', exact: true }).click();
  const persona = hub.getByRole('tabpanel', { name: 'Fairy 人设', exact: true });
  const personaBefore = await readSettings('fairy-persona');
  const enabled = persona.getByRole('checkbox', { name: '使用 Fairy 人设', exact: true });
  const enabledBefore = await enabled.isChecked();
  if (!enabledBefore) await enabled.click();
  const identityBefore = await readSettings('fairy-identity');
  const identityMode = persona.getByLabel('Fairy 将我识别为', { exact: true });
  await saveAction(() => identityMode.selectOption('custom'), 'fairy-identity');
  for (const [label, field, value] of [
    ['自定义称呼', 'customName', '测试称呼'],
    ['第二助手（可选）', 'secondAssistant', '测试助手'],
    ['家庭成员（可选）', 'household', '安比、妮可'],
  ]) {
    const input = persona.getByLabel(label, { exact: true });
    const saved = await saveAction(() => input.fill(value), 'fairy-identity');
    assert.deepEqual(saved[field], field === 'household' ? ['安比', '妮可'] : value);
    await saveAction(() => input.fill(field === 'household' ? (identityBefore[field] || []).join('、') : identityBefore[field] || ''), 'fairy-identity');
  }
  await saveAction(() => identityMode.selectOption(identityBefore.mode || 'ling'), 'fairy-identity');
  const text = persona.locator('textarea');
  const original = await text.inputValue();
  const defaultResponse = await page.request.get(new URL('/dsh-fairy/persona', page.url()).href);
  const defaultText = (await defaultResponse.json()).value.defaultText;
  assert.equal(original, personaBefore.text?.trim() ? personaBefore.text : defaultText);
  const restore = persona.getByRole('button', { name: '恢复默认', exact: true });
  assert.equal(await restore.isVisible(), original !== defaultText || !!personaBefore.corpus?.length);
  await text.fill(`${defaultText}\n自定义编辑验收。`);
  assert.equal(await restore.isVisible(), true);
  await text.fill(defaultText);
  assert.equal(await restore.isVisible(), !!personaBefore.corpus?.length);
  assert.equal(await persona.locator('.dsh-fairy-card-head').count(), 0);
  assert.equal(await persona.locator('details').count(), 0);
  const corpusAdd = persona.getByRole('button', { name: '添加语料', exact: true });
  const corpusPicker = persona.locator('.dsh-fairy-corpus-picker');
  const chips = persona.locator('.dsh-fairy-corpus-chip');
  assert.equal(await persona.getByText('可直接编辑；留空保存后使用默认人设。', { exact: true }).count(), 0);
  assert.equal(await corpusPicker.isVisible(), false);
  const buttonBefore = await corpusAdd.boundingBox();
  await corpusAdd.click();
  const candidate = corpusPicker.locator('button:not(:disabled)').first();
  await candidate.waitFor();
  const candidateName = (await candidate.getAttribute('aria-label')).replace('，点击添加', '');
  const candidateId = (await candidate.getAttribute('title')).split('（')[0];
  const chipCountBefore = await chips.count();
  await page.route('**/dsh-fairy/persona/corpus/file?**', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"语料暂不可读"}' }));
  await candidate.click();
  await persona.getByRole('alert').filter({ hasText: '语料读取失败' }).waitFor();
  assert.equal(await text.inputValue(), defaultText);
  assert.equal(await chips.count(), chipCountBefore);
  assert.equal(await corpusPicker.isVisible(), true);
  await page.unroute('**/dsh-fairy/persona/corpus/file?**');
  await candidate.click();
  await persona.getByText(`已添加“${candidateName}”，尚未保存`, { exact: true }).waitFor();
  assert.equal(await corpusPicker.isVisible(), false);
  assert.equal(await text.inputValue(), defaultText);
  assert.equal(await chips.count(), chipCountBefore + 1);
  const buttonAfter = await corpusAdd.boundingBox();
  assert.equal(buttonAfter.x, buttonBefore.x);
  const chip = chips.filter({ has: page.getByRole('button', { name: candidateName, exact: true }) });
  assert.ok((await chip.boundingBox()).x >= buttonAfter.x + buttonAfter.width);
  await chip.getByRole('button', { name: candidateName, exact: true }).click();
  await persona.locator('.dsh-fairy-corpus-preview pre').waitFor();
  assert.ok((await persona.locator('.dsh-fairy-corpus-preview pre').innerText()).length > 0);
  await corpusAdd.click();
  assert.equal(await persona.locator('.dsh-fairy-corpus-preview').count(), 0);
  assert.equal(await corpusPicker.getByRole('button', { name: `${candidateName}，已添加`, exact: true }).isEnabled(), false);
  await page.keyboard.press('Escape');
  assert.equal(await corpusPicker.isVisible(), false);
  await chip.getByRole('button', { name: `移除${candidateName}`, exact: true }).click();
  assert.equal(await chips.count(), chipCountBefore);
  assert.equal(await text.inputValue(), defaultText);
  await persona.getByRole('button', { name: '撤销上次操作', exact: true }).click();
  assert.equal(await chips.count(), chipCountBefore + 1);
  await page.route('**/dsh-fairy/settings?ns=fairy-persona', (route) => route.request().method() === 'PUT' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' }) : route.continue());
  await persona.getByRole('button', { name: '保存更改', exact: true }).click();
  await persona.getByRole('alert').filter({ hasText: '保存失败' }).waitFor();
  assert.equal(await chips.count(), chipCountBefore + 1);
  assert.equal(await text.inputValue(), defaultText);
  await page.unroute('**/dsh-fairy/settings?ns=fairy-persona');
  await persona.getByRole('button', { name: '保存更改', exact: true }).click();
  await persona.getByText('已保存', { exact: true }).waitFor();
  const attachedSaved = await readSettings('fairy-persona');
  assert.ok(attachedSaved.corpus.includes(candidateId));
  assert.equal(attachedSaved.text, '');
  const composed = await (await page.request.get(new URL('/dsh-fairy/persona', page.url()).href)).json();
  assert.ok(composed.value.composed.corpus.includes(candidateId));
  await chip.getByRole('button', { name: `移除${candidateName}`, exact: true }).click();
  await persona.getByRole('button', { name: '保存更改', exact: true }).click();
  await persona.getByText('已保存', { exact: true }).waitFor();
  assert.equal((await readSettings('fairy-persona')).corpus.includes(candidateId), false);
  const removedComposed = await (await page.request.get(new URL('/dsh-fairy/persona', page.url()).href)).json();
  assert.equal(removedComposed.value.composed.corpus.includes(candidateId), false);
  await corpusAdd.click();
  await corpusPicker.getByRole('button', { name: `${candidateName}，点击添加`, exact: true }).click();
  await corpusPicker.waitFor({ state: 'hidden' });
  await restore.click();
  assert.equal(await text.inputValue(), defaultText);
  assert.equal(await restore.isVisible(), false);
  await persona.getByRole('button', { name: '撤销上次操作', exact: true }).click();
  assert.equal(await chips.count(), chipCountBefore + 1);
  assert.equal(await text.inputValue(), defaultText);
  await restore.click();
  await text.fill('');
  assert.equal(await text.inputValue(), '');
  await persona.getByRole('button', { name: '保存更改', exact: true }).click();
  await persona.getByText('已保存，使用默认人设', { exact: true }).waitFor();
  assert.equal(await text.inputValue(), defaultText);
  assert.equal((await readSettings('fairy-persona')).text, '');
  await text.fill('正式人设文案与布局验收。');
  await enabled.click();
  assert.equal(await text.isVisible(), false);
  assert.equal(await corpusAdd.isVisible(), false);
  await enabled.click();
  assert.equal(await text.inputValue(), '正式人设文案与布局验收。');
  await enabled.click();
  const writes = [];
  const recordPersona = (request) => {
    if (request.method() === 'PUT' && request.url().includes('/dsh-fairy/settings?ns=fairy-persona')) writes.push(request.postDataJSON());
  };
  page.on('request', recordPersona);
  await persona.getByRole('button', { name: '保存更改', exact: true }).click();
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll('.dsh-fairy-persona-save button')].find((element) => element.textContent === '保存更改');
    return button?.disabled === true;
  });
  const savedPersona = await readSettings('fairy-persona');
  assert.equal(savedPersona.text, '正式人设文案与布局验收。');
  assert.equal(savedPersona.enabled, false);
  assert.deepEqual(writes, [{ value: { text: '正式人设文案与布局验收。', enabled: false, corpus: [] } }]);
  page.off('request', recordPersona);
  await enabled.click();
  await text.fill('保存失败仍保留的草稿。');
  await page.route('**/dsh-fairy/settings?ns=fairy-persona', (route) => route.request().method() === 'PUT' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' }) : route.continue());
  await persona.getByRole('button', { name: '保存更改', exact: true }).click();
  await persona.getByRole('alert').filter({ hasText: '保存失败' }).waitFor();
  assert.equal(await text.inputValue(), '保存失败仍保留的草稿。');
  assert.equal(await enabled.isChecked(), true);
  await page.unroute('**/dsh-fairy/settings?ns=fairy-persona');
  // 恢复隔离实例的人设，以免回归检查遗留测试配置。
  for (const id of personaBefore.corpus || []) {
    await corpusAdd.click();
    const option = corpusPicker.locator('button');
    const matching = await option.evaluateAll((buttons, id) => buttons.findIndex((button) => button.title.startsWith(`${id}（`)), id);
    assert.ok(matching >= 0);
    await option.nth(matching).click();
    await corpusPicker.waitFor({ state: 'hidden' });
  }
  await text.fill(personaBefore.text?.trim() ? personaBefore.text : defaultText);
  if (await enabled.isChecked() !== enabledBefore) await enabled.click();
  await persona.getByRole('button', { name: '保存更改', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.dsh-fairy-persona-save button')].some((element) => element.textContent === '保存更改' && element.disabled));
  assert.deepEqual(await readSettings('fairy-persona'), { ...savedPersona, text: !personaBefore.text?.trim() || personaBefore.text === defaultText ? '' : personaBefore.text, enabled: enabledBefore, corpus: personaBefore.corpus || [] });
  if (!enabledBefore) await enabled.click();
  await text.fill('菜单切换保留未保存的人设正文。');
  await hub.locator('[role="tab"][data-dirty="true"]').waitFor();
  await hub.getByRole('tab', { name: '语音服务', exact: true }).click();
  const voice = hub.getByRole('tabpanel', { name: '语音服务', exact: true });
  assert.equal(await voice.getByText('语音简报', { exact: true }).count(), 0);
  assert.equal(await voice.locator('input[type="password"]').count(), 0);
  const localAdvanced = voice.locator('details').filter({ has: page.getByText('高级设置', { exact: true }) });
  assert.equal(await localAdvanced.getAttribute('open'), null);
  await top();
  await page.screenshot({ path: new URL('voice-local.png', out).pathname });
  await localAdvanced.locator('summary').click();
  assert.equal(await voice.getByLabel('合成端点', { exact: true }).isVisible(), true);
  await voice.getByRole('button', { name: '云端 API', exact: true }).click();
  assert.equal(await voice.locator('input[type="password"]').count(), 1);
  assert.equal(await voice.getByText('连接与鉴权', { exact: true }).isVisible(), true);
  const endpoint = voice.getByLabel('合成端点', { exact: true });
  await endpoint.fill('https://example.invalid/v1/audio/speech');
  await voice.getByRole('button', { name: '保存', exact: true }).click();
  await voice.getByText('请填写模型 ID', { exact: true }).waitFor();
  assert.equal(await voice.getByLabel('模型', { exact: true }).getAttribute('aria-invalid'), 'true');
  await voice.getByLabel('模型', { exact: true }).fill('unsaved/model');
  await voice.getByText('请填写模型 ID', { exact: true }).waitFor({ state: 'hidden' });
  await hub.getByRole('tab', { name: 'Fairy 人设', exact: true }).click();
  assert.equal(await text.inputValue(), '菜单切换保留未保存的人设正文。');
  await text.fill(original);
  await top();
  await page.screenshot({ path: new URL('persona.png', out).pathname });
  await hub.getByRole('tab', { name: '语音服务', exact: true }).click();
  assert.equal(await endpoint.inputValue(), 'https://example.invalid/v1/audio/speech');
  await voice.getByRole('button', { name: '本地部署', exact: true }).click();
  assert.equal(await localAdvanced.getAttribute('open'), null);
  assert.equal(await voice.locator('input[type="password"]').count(), 0);
  await voice.getByRole('button', { name: '云端 API', exact: true }).click();
  assert.equal(await endpoint.inputValue(), 'https://example.invalid/v1/audio/speech');
  const cloudFont = await voice.getByLabel('模型', { exact: true }).evaluate((element) => getComputedStyle(element).fontFamily);
  assert.equal(cloudFont, typography.body.family);
  await top();
  await page.screenshot({ path: new URL('voice.png', out).pathname });
  await page.getByRole('button', { name: '通用设置', exact: true }).click();
  const themes = page.getByRole('button', { name: /^(浅色|深色|跟随系统)$/ });
  const themeBefore = await themes.evaluateAll((elements) => elements.find((element) => element.getAttribute('aria-pressed') === 'true')?.textContent?.trim());
  await page.getByRole('button', { name: '深色', exact: true }).click();
  await fairy.click();
  await hub.getByRole('tab', { name: '语音服务', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.dsh-fairy-settings-panel:not([hidden]) button')].some((button) => button.textContent === '保存' && !button.disabled));
  await top();
  await page.screenshot({ path: new URL('dark.png', out).pathname });
  await page.getByRole('button', { name: '通用设置', exact: true }).click();
  await page.getByRole('button', { name: themeBefore || '跟随系统', exact: true }).click();
  await fairy.click();
  await hub.getByRole('tab', { name: '语音服务', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.dsh-fairy-settings-panel:not([hidden]) button')].some((button) => button.textContent === '保存' && !button.disabled));
  await page.setViewportSize({ width: 390, height: 844 });
  await hub.getByRole('tab', { name: 'Fairy 人设', exact: true }).click();
  const narrowButtonBefore = await corpusAdd.boundingBox();
  for (let index = 0; index < 3; index++) {
    await corpusAdd.click();
    const option = corpusPicker.locator('button:not(:disabled)').first();
    if (!await option.count()) { await page.keyboard.press('Escape'); break; }
    await option.click();
    await corpusPicker.waitFor({ state: 'hidden' });
  }
  const narrowButtonAfter = await corpusAdd.boundingBox();
  assert.equal(narrowButtonAfter.x, narrowButtonBefore.x);
  const chipLayout = await persona.locator('.dsh-fairy-corpus-controls').evaluate((element) => {
    const button = element.querySelector('.dsh-fairy-corpus-add').getBoundingClientRect();
    return [...element.querySelectorAll('.dsh-fairy-corpus-chip')].every((chip) => {
      const rect = chip.getBoundingClientRect();
      return rect.left >= button.right && rect.right <= element.getBoundingClientRect().right + 1 && chip.scrollWidth <= chip.clientWidth + 1;
    });
  });
  assert.equal(chipLayout, true);
  const personaOverflow = await persona.evaluate((element) => element.scrollWidth > element.clientWidth + 1);
  assert.equal(personaOverflow, false);
  await top();
  await page.screenshot({ path: new URL('persona-narrow.png', out).pathname });
  await hub.getByRole('tab', { name: '语音服务', exact: true }).click();
  await top();
  await page.screenshot({ path: new URL('narrow.png', out).pathname });
  const overflow = await hub.evaluate((element) => element.scrollWidth > element.clientWidth + 1);
  assert.equal(overflow, false);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const motion = await hub.locator('.dsh-fairy-details-summary').first().evaluate((element) => getComputedStyle(element, '::before').transitionDuration);
  assert.equal(motion, '0s');
  assert.deepEqual(errors, []);
  assert.deepEqual(briefRequests, []);
  const result = { host: 'DSH 0.2.2-rc.5 官方宿主', corpusInlinePicker: true, corpusSelectionCloses: true, corpusReadFailureKeepsDraft: true, corpusSaveFailureKeepsTags: true, corpusSavedAndRemovedFromPrompt: true, corpusPreview: true, corpusDuplicateDisabled: true, corpusRemoveUndo: true, corpusButtonStable: true, narrowChipLayout: chipLayout, localAdvancedCollapsed: true, localAuthHidden: true, cloudAuthVisible: true, briefRemoved: true, briefRequests, typography, tabs: 3, toggleResults, updateLayout, personaMerged: true, corpusAdded: true, defaultPersonaLoaded: true, restoreOnlyWhenDifferent: true, restoreUndo: true, emptySaveUsesDefault: true, personaOffHidesEditor: true, offOnPreservesDraft: true, atomicPersonaSave: true, failedSaveKeepsDraft: true, personaSavedAndRestored: true, personaNarrowOverflow: personaOverflow, identitySavedAndRestored: true, cloudInputFontMatches: true, inlineValidation: true, pendingDraftIndicator: true, lightAndDark: true, draftsPreserved: true, narrowOverflow: false, reducedMotion: motion, pageErrors: errors };
  await writeFile(new URL('verification.json', out), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  await page.screenshot({ path: new URL('failure.png', out).pathname }).catch(() => {});
  console.error({ error: String(error), visible: (await page.locator('body').innerText()).slice(-3500) });
  throw error;
} finally {
  await browser.close();
}
