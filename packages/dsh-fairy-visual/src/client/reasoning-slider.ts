import { REASONING_SPRITE } from './reasoning-sprite';

/*
 * MIT License — Copyright (c) 2026 HanaAyane
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
// 布局、拖动预览与像素波纹来自 dsh-reasoning-effort 0.9.0（MIT）。
// 二级菜单兼容入口仍提交宿主选项；一级槽位直接复用宿主 ModelDirectory。
export function mountReasoningSlider(group: HTMLElement, options: HTMLElement[], chibi: boolean) {
  const selected = () => Math.max(0, options.findIndex(n => n.getAttribute('aria-checked') === 'true'));
  const slider = mountReasoningControl(group, options.map(option => option.textContent?.trim() || ''), selected(), index => options[index]?.click(), chibi);
  if (options.includes(document.activeElement as HTMLElement)) group.querySelector<HTMLInputElement>('input')?.focus();
  const observer = new MutationObserver(() => slider.setValue(selected()));
  options.forEach(n => observer.observe(n, { attributes: true, attributeFilter: ['aria-checked'] }));
  return { ...slider, dispose() { observer.disconnect(); slider.dispose(); } };
}

export function mountReasoningControl(group: HTMLElement, labels: string[], initial: number, select: (index: number) => void, chibi: boolean, ariaLabel = '推理等级', valueHost?: HTMLElement) {
  const maximum = Math.max(1, labels.length - 1);
  let committed = initial;
  const root = document.createElement('div');
  root.className = `re-effort${chibi ? ' is-chibi' : ''}`;
  root.setAttribute('data-dsh-fairy-reasoning-slider', 'true');
  const slider = document.createElement('div');
  slider.className = 're-effort-slider';
  const track = document.createElement('div');
  track.className = 're-effort-track';
  const fx = document.createElement('div');
  fx.className = 're-effort-fx';
  const canvas = document.createElement('canvas');
  canvas.className = 're-effort-canvas';
  const flare = document.createElement('span');
  flare.className = 're-effort-flare';
  fx.append(canvas, flare);
  const input = document.createElement('input');
  input.className = 're-effort-input';
  input.type = 'range';
  input.min = '0';
  input.max = String(labels.length - 1);
  input.step = '0.01';
  input.setAttribute('aria-label', ariaLabel);
  const knob = document.createElement('span');
  knob.className = 're-effort-knob';
  knob.style.setProperty('--dsh-fairy-runner', `url("${REASONING_SPRITE}")`);
  [track, fx, knob].forEach(n => n.setAttribute('aria-hidden', 'true'));
  slider.append(track, fx, input, knob);
  const ticks = document.createElement('div');
  ticks.className = 're-effort-ticks';
  labels.forEach((_, index) => {
    const tick = document.createElement('span');
    tick.className = 're-effort-tick';
    tick.textContent = '·';
    tick.title = labels[index];
    tick.style.left = `${index / maximum * 100}%`;
    tick.setAttribute('aria-hidden', 'true');
    ticks.append(tick);
  });
  const name = document.createElement('div');
  name.className = 're-effort-name';
  name.setAttribute('role', 'status');
  name.setAttribute('aria-live', 'polite');
  root.append(slider, ticks);
  // 一级菜单将读数放在标题行，共用预览与回滚逻辑，避免出现两份不同步的等级。
  (valueHost ?? root).append(name);
  group.append(root);
  group.setAttribute('data-dsh-fairy-reasoning-track', 'true');
  let preview = initial;
  let pending = false;
  let pointer: number | null = null;
  let frame = 0;
  const context = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const paint = (raw: number) => {
    preview = Math.max(0, Math.min(labels.length - 1, raw));
    input.value = String(preview);
    const selected = Math.round(preview);
    slider.style.setProperty('--re-progress', `${preview / maximum * 100}%`);
    slider.toggleAttribute('data-top', selected === labels.length - 1);
    input.setAttribute('aria-valuetext', labels[selected]);
    input.title = `${ariaLabel}：${labels[selected]}`;
    if (name.textContent !== labels[selected]) name.textContent = labels[selected];
    [...ticks.children].forEach((tick, i) => tick.classList.toggle('is-selected', i === selected));
    draw(performance.now());
  };
  const draw = (time: number) => {
    if (!context) return;
    const { width, height } = canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    drawRadiation(context, width, height, time, preview / maximum, pointer !== null);
  };
  const loop = (time: number) => {
    frame = 0;
    if (document.hidden || reduced.matches || document.documentElement.getAttribute('data-dsh-fairy-power-mode') === 'low-power') return;
    draw(time);
    frame = requestAnimationFrame(loop);
  };
  const resume = () => {
    if (frame) cancelAnimationFrame(frame);
    draw(performance.now());
    frame = requestAnimationFrame(loop);
  };
  const rawFrom = (x: number) => {
    const bounds = input.getBoundingClientRect();
    return bounds.width > 0 ? (x - bounds.left) / bounds.width * maximum : preview;
  };
  const blocked = () => input.disabled || pending;
  const commit = () => { if (!blocked()) { paint(Math.round(preview)); select(Math.round(preview)); } };
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    if (blocked()) { event.preventDefault(); return; }
    event.preventDefault();
    input.focus();
    pointer = event.pointerId;
    input.setPointerCapture(pointer);
    root.classList.add('is-dragging');
    paint(rawFrom(event.clientX));
  };
  const move = (event: PointerEvent) => { if (pointer === event.pointerId) paint(rawFrom(event.clientX)); };
  const up = (event: PointerEvent) => {
    if (pointer !== event.pointerId) return;
    paint(rawFrom(event.clientX));
    pointer = null;
    if (input.hasPointerCapture(event.pointerId)) input.releasePointerCapture(event.pointerId);
    root.classList.remove('is-dragging');
    commit();
  };
  const cancel = () => {
    if (pointer !== null && input.hasPointerCapture(pointer)) input.releasePointerCapture(pointer);
    pointer = null;
    root.classList.remove('is-dragging');
    paint(committed);
  };
  const keydown = (event: KeyboardEvent) => {
    const index = Math.round(preview);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? labels.length - 1
      : ['ArrowLeft', 'ArrowDown', 'PageDown'].includes(event.key) ? index - 1
      : ['ArrowRight', 'ArrowUp', 'PageUp'].includes(event.key) ? index + 1 : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (blocked()) return;
    paint(next);
    commit();
  };
  const change = () => { if (pointer === null && !blocked()) { paint(Number(input.value)); commit(); } };
  input.addEventListener('pointerdown', down);
  input.addEventListener('pointermove', move);
  input.addEventListener('pointerup', up);
  input.addEventListener('pointercancel', cancel);
  input.addEventListener('keydown', keydown);
  input.addEventListener('change', change);
  const resize = new ResizeObserver(() => draw(performance.now()));
  resize.observe(canvas);
  document.addEventListener('visibilitychange', resume);
  reduced.addEventListener('change', resume);
  const power = new MutationObserver(resume);
  power.observe(document.documentElement, { attributes: true, attributeFilter: ['data-dsh-fairy-power-mode', 'data-dsh-fairy-theme'] });
  paint(preview);
  resume();
  return {
    setChibi(value: boolean) { root.classList.toggle('is-chibi', value); },
    setValue(value: number) { committed = value; if (pointer === null && !pending) paint(value); },
    setDisabled(value: boolean) {
      input.disabled = value;
      input.setAttribute('aria-disabled', String(blocked()));
      root.toggleAttribute('data-disabled', value);
    },
    setPending(value: boolean) {
      // 保存只阻止再次调整，不禁用原生输入，避免失焦、闪暗与预览回弹。
      pending = value;
      input.setAttribute('aria-disabled', String(blocked()));
      root.toggleAttribute('data-pending', value);
      if (!value && pointer === null) paint(committed);
    },
    dispose() {
      cancelAnimationFrame(frame);
      cancel();
      resize.disconnect();
      power.disconnect();
      document.removeEventListener('visibilitychange', resume);
      reduced.removeEventListener('change', resume);
      name.remove();
      root.remove();
      group.removeAttribute('data-dsh-fairy-reasoning-track');
    },
  };
}

function drawRadiation(context: CanvasRenderingContext2D, width: number, height: number, time: number, progress: number, dragging: boolean) {
  const origin = progress * width;
  const isDark = document.documentElement.getAttribute('data-dsh-fairy-theme') !== 'light';
  const cell = 4, speed = dragging ? 2.8 : 1;
  context.clearRect(0, 0, width, height);
  if (origin <= 0) return;
  context.save();
  context.beginPath();
  context.rect(0, 0, origin, height);
  context.clip();
  for (let x = 0; x < origin; x += cell) {
    const delta = x + cell * 0.5 - origin, distance = Math.abs(delta);
    const sinA = Math.max(0, Math.sin(distance / 10 - time * 0.0074 * speed));
    const sinB = Math.max(0, Math.sin(distance / 23 - time * 0.0041 * speed + 1.7));
    const sinC = Math.max(0, Math.sin(distance / 40 - time * 0.0022 * speed + 3.4));
    const waveA = Math.pow(sinA, 2.6), waveB = Math.pow(sinB, 3.2), waveC = Math.pow(sinC, 4);
    const crest = Math.pow(sinA, 15) + Math.pow(sinB, 18) * 0.78;
    const wave = Math.min(1, waveA * 0.76 + waveB * 0.58 + waveC * 0.32);
    const trail = 0.38 + 0.62 * Math.exp(-distance / Math.max(55, width * 0.72));
    const pillar = Math.pow(Math.max(0, Math.sin(x / 20 + time * 0.0016)), 3) * 0.27;
    const energy = trail * (wave * 1.04 + pillar + crest * 0.32);
    if (energy > 0.012) {
      const nearness = Math.max(0, 1 - distance / Math.max(1, width * 0.78));
      const red = isDark ? Math.round(42 + 124 * nearness + 75 * wave) : Math.round(28 + 58 * nearness + 15 * wave);
      const green = isDark ? Math.round(56 + 58 * nearness + 44 * crest) : Math.round(88 + 72 * nearness + 30 * crest);
      const blue = isDark ? Math.round(175 + 72 * nearness + 8 * wave) : Math.round(182 + 62 * nearness);
      const alpha = isDark ? Math.min(0.88, energy * 0.72) : Math.min(0.62, energy * 0.54);
      context.fillStyle = `rgba(${red},${green},${blue},${alpha})`;
      context.fillRect(x, 0, cell - 1, height);
    }
    for (let y = 0; y < height; y += cell) {
      const deltaY = y + cell * 0.5 - height * 0.5, radial = Math.hypot(delta / 38, deltaY / 11);
      const halo = Math.exp(-radial * 0.96) * 1.08;
      const shape = 0.58 + 0.42 * Math.cos((deltaY / height) * Math.PI);
      const grain = 0.72 + 0.28 * Math.sin(x * 0.73 + y * 1.31 + time * 0.006);
      const alpha = Math.min(0.96, (energy * 0.88 + halo + crest * 0.19) * shape * grain);
      if (alpha < 0.035) continue;
      const hot = Math.max(0, 1 - radial / 2.4);
      const red = isDark ? Math.round(54 + 148 * hot + 42 * wave + 35 * crest) : Math.round(25 + 72 * hot + 12 * wave);
      const green = isDark ? Math.round(68 + 78 * hot + 46 * crest) : Math.round(98 + 72 * hot + 24 * crest);
      const blue = isDark ? Math.round(186 + 64 * hot) : Math.round(194 + 56 * hot);
      context.fillStyle = `rgba(${red},${green},${blue},${isDark ? alpha : alpha * 0.72})`;
      context.fillRect(x, y, cell - 1, cell - 1);
    }
  }
  for (let i = 0; i < 14; i++) {
    const travel = (time * (dragging ? 0.16 : 0.065) * (0.78 + (i % 5) * 0.09) + i * 23) % Math.max(30, origin + 64);
    const x = origin - travel;
    if (x < -24 || x > width + 16) continue;
    const y = 3 + ((i * 13 + Math.sin(time * 0.003 + i) * 5) % Math.max(7, height - 6));
    const length = 4 + (i % 4) * 4 + (dragging ? 6 : 0), alpha = 0.28 + (i % 5) * 0.1;
    const streak = context.createLinearGradient(x, 0, x + length, 0);
    streak.addColorStop(0, isDark ? 'rgba(72,118,255,0)' : 'rgba(24,94,184,0)');
    streak.addColorStop(0.68, isDark ? `rgba(112,135,255,${alpha})` : `rgba(36,108,202,${alpha * 0.72})`);
    streak.addColorStop(1, isDark ? `rgba(236,222,255,${Math.min(1, alpha + 0.26)})` : `rgba(103,175,248,${Math.min(0.82, alpha + 0.18)})`);
    context.fillStyle = streak;
    context.fillRect(x, y, length, i % 3 === 0 ? 2 : 1);
  }
  const glow = context.createRadialGradient(origin, height / 2, 0, origin, height / 2, 24);
  glow.addColorStop(0, isDark ? 'rgba(255,255,255,.82)' : 'rgba(255,255,255,.86)');
  glow.addColorStop(0.14, isDark ? 'rgba(183,190,255,.54)' : 'rgba(162,210,255,.48)');
  glow.addColorStop(0.44, isDark ? 'rgba(103,74,255,.28)' : 'rgba(37,112,207,.22)');
  glow.addColorStop(1, isDark ? 'rgba(86,31,210,0)' : 'rgba(25,91,181,0)');
  context.fillStyle = glow;
  context.fillRect(origin - 26, 0, 52, height);
  context.restore();
}
