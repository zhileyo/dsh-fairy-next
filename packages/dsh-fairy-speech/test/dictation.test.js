import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('官方听写开始前取消播放，录音中禁止重入，退出与卸载恢复监听状态', () => {
  const source = readFileSync(new URL('../src/client/index.tsx', import.meta.url), 'utf8');
  const start = source.indexOf('      React.useEffect(() => {\n        const sync = () => {');
  const end = source.indexOf('      }, [cancelPlayback]);', start);
  assert.ok(start >= 0 && end > start);
  let active = false, cancelled = 0, state = false, cleanup, observer;
  const listeners = new Map();
  const inputPaused = { current: false };
  const context = {
    React: { useEffect(callback) { cleanup = callback(); } },
    inputPaused,
    setInputActive(value) { state = value; },
    cancelPlayback() { cancelled++; },
    document: {
      documentElement: {},
      querySelector() { return active ? {} : null; },
      addEventListener(name, callback, capture) { assert.equal(capture, true); listeners.set(name, callback); },
      removeEventListener(name, callback) { assert.equal(listeners.get(name), callback); listeners.delete(name); },
    },
    MutationObserver: class {
      constructor(callback) { observer = this; this.callback = callback; }
      observe() {}
      disconnect() { this.disconnected = true; }
    },
    queueMicrotask(callback) { callback(); },
  };
  vm.runInNewContext(source.slice(start, end) + '      }, [cancelPlayback]);', context);
  assert.equal(state, false);
  active = true;
  listeners.get('click')({ target: { closest: () => ({}) } });
  assert.equal(cancelled, 1);
  assert.equal(inputPaused.current, true);
  assert.equal(state, true);
  observer.callback();
  observer.callback();
  assert.equal(cancelled, 1, '普通 DOM 更新不得反复取消播放');
  active = false;
  observer.callback();
  assert.equal(inputPaused.current, false);
  assert.equal(state, false);
  active = true;
  observer.callback();
  assert.equal(cancelled, 2, '键盘等宿主入口也应停止播放');
  cleanup();
  assert.equal(listeners.size, 0);
  assert.equal(observer.disconnected, true);
});
