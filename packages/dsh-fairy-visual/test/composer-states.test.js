import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';

function load(name, overrides = {}) {
  const url = new URL(`../src/client/${name}.ts`, import.meta.url);
  const compiled = ts.transpileModule(readFileSync(url, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} }, nativeRequire = createRequire(url);
  vm.runInNewContext(compiled, {
    exports: module.exports, module, console,
    require: name => overrides[name] || nativeRequire(name),
    getComputedStyle: node => ({ display: node.getAttribute('data-slot') ? 'contents' : 'flex' }),
  });
  return module.exports.default;
}

class Node {
  constructor(tag, attributes = {}, children = []) {
    this.tagName = tag.toUpperCase(); this.attributes = new Map(Object.entries(attributes));
    this.children = children; this.isConnected = true;
    children.forEach(child => { child.parentElement = this; });
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  matches(selector) {
    return selector.split(',').some(part => {
      const tag = part.trim().match(/^[a-z]+/i)?.[0];
      if (tag && tag.toUpperCase() !== this.tagName) return false;
      const attrs = [...part.matchAll(/\[([\w-]+)(\^?=)?"?([^\]"]*)"?\]/g)];
      return attrs.length > 0 && attrs.every(([, key, operator, value]) => operator === '^='
        ? this.getAttribute(key)?.startsWith(value)
        : operator === '=' ? this.getAttribute(key) === value : this.attributes.has(key));
    });
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [
      ...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) || null; }
  contains(node) { return this === node || this.children.some(child => child.contains(node)); }
}

const adapter = load('dom-adapter');
const projection = load('composer-marker-projection', {
  './dom-adapter': { default: adapter },
  './composer-attachments': { default: { attachmentSlot: () => null, attachmentRail: () => null } },
});

for (const label of ['发送消息', '正在发送消息', '排队发送', '插话发送', '继续生成', '停止',
  'Send message', 'Sending message', 'Queue message', 'Steer message', 'Continue generating', 'Stop']) {
  test(`输入控件在“${label}”阶段保留原布局与官方事件节点`, () => {
    const send = new Node('button', { 'aria-label': label });
    const model = new Node('div', {}, [new Node('button', { 'aria-label': '选择模型，当前模型' })]);
    const activity = new Node('div', {}, [new Node('div', { 'data-slot': 'conversation.input.activity' },
      [new Node('button', { 'aria-label': '开始录音' })])]);
    const tools = new Node('div');
    const trailing = new Node('div', {}, [
      new Node('div', { 'data-slot': 'conversation.input.model' }, [model]), activity, send,
    ]);
    const row = new Node('div', {}, [tools, trailing]);
    const card = new Node('div', { 'data-composer-card': 'true' }, [new Node('div', { 'data-input-scroll': '' }), row]);
    const context = new Node('span', {}, [new Node('button', { 'aria-label': '上下文已用 0%' })]);
    const root = new Node('div', {}, [card, new Node('div', { 'data-composer-dock': '' }, [context])]);
    new Node('div', { 'data-composer-seat': '' }, [root]);
    const dispose = projection.markControls(card);
    assert.equal(adapter.sendButton(card), send);
    assert.equal(row.getAttribute('data-dsh-fairy-composer-row'), 'true');
    assert.equal(row.getAttribute('data-dsh-fairy-composer-accessory'), null);
    assert.equal(send.getAttribute('data-dsh-fairy-composer-send-control'), 'true');
    assert.equal(activity.getAttribute('data-dsh-fairy-composer-input-activity'), 'true');
    assert.equal(context.getAttribute('data-dsh-fairy-composer-context-control'), 'true');
    dispose();
    assert.equal(row.getAttribute('data-dsh-fairy-composer-row'), null);
    assert.equal(context.getAttribute('data-dsh-fairy-composer-context-control'), null);
  });
}

test('data-sending 优先于停止按钮和不同语言文案，原生插槽提供结构回退', () => {
  const stop = new Node('button', { 'aria-label': '停止' });
  const sending = new Node('button', { 'aria-label': 'メッセージを送信中', 'data-sending': '' });
  const root = new Node('div', {}, [stop, sending]);
  assert.equal(adapter.sendButton(root), sending);
  const trailing = new Node('div', {}, [stop, sending]);
  const sendingRow = new Node('div', {}, [new Node('div'), trailing]);
  const sendingCard = new Node('div', {}, [new Node('div', { 'data-input-scroll': '' }), sendingRow]);
  new Node('div', {}, [sendingCard]);
  const clearSending = projection.markControls(sendingCard);
  assert.equal(sending.getAttribute('data-dsh-fairy-composer-send-control'), 'true');
  assert.equal(stop.getAttribute('data-dsh-fairy-composer-interrupt-control'), 'true');
  clearSending();
  const row = new Node('div', {}, [new Node('div'), new Node('div', {}, [
    new Node('div', { 'data-slot': 'conversation.input.activity' }),
  ])]);
  const card = new Node('div', {}, [new Node('div', { 'data-input-scroll': '' }), row]);
  new Node('div', {}, [card]);
  const dispose = projection.markControls(card);
  assert.equal(row.getAttribute('data-dsh-fairy-composer-row'), 'true');
  assert.equal(row.getAttribute('data-dsh-fairy-composer-accessory'), null);
  dispose();
});

test('原生按钮文案触发重绑定，工作区投影文案不能触发自身更新循环', () => {
  const source = readFileSync(new URL('../src/client/composer-dock.ts', import.meta.url), 'utf8');
  const start = source.indexOf('    const composerStructureChanged = (record) => {');
  const end = source.indexOf('\n    if (records.some', start);
  assert.ok(start >= 0 && end > start);
  const context = { OFFICIAL_ATTRIBUTES: adapter.OFFICIAL_ATTRIBUTES, headerPresetChanged: () => false };
  vm.runInNewContext(source.slice(start, end) + '\nglobalThis.accepts = composerStructureChanged;', context);
  const send = new Node('button', { 'aria-label': '正在发送消息' });
  const card = new Node('div', { 'data-composer-card': 'true' }, [send]);
  const projection = new Node('div', { 'data-dsh-fairy-composer-workspace-projection': 'true' },
    [new Node('button', { 'aria-label': '标准模式' })]);
  new Node('div', { 'data-composer-seat': '' }, [card, projection]);
  assert.equal(context.accepts({ type: 'attributes', attributeName: 'aria-label', target: send }), true);
  assert.equal(context.accepts({ type: 'attributes', attributeName: 'aria-label', target: projection.children[0] }), false);
});
