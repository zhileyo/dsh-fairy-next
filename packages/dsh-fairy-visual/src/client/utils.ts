import { ACCENT_ATTR, CHIBI_THUMB_ATTR, MODE_ATTR, POWER_MODE_ATTR, THEME_ATTR } from './constants.js';

import { deriveSessionComfort } from './comfort-detector.js';
import { mountReasoningSlider } from './reasoning-slider.js';

export function deriveSessionActivity(snapshot) {
  if (deriveSessionComfort(snapshot)) return 'comforting';
  return snapshot?.running === true ? 'thinking' : 'normal';
}


export function createDocumentModeProjection() {
const INJECTED_ATTR = 'data-dsh-fairy-chibi-injected';
let chibiWanted = false;
let thumbObserver = null;
let thumbFrame = 0;
let disposed = false;
const sliders = new Map<HTMLElement, ReturnType<typeof mountReasoningSlider>>();

/** The third-party slider keys its sprite thumb off a `.is-chibi` class it only
 *  picks up at module init. Adding the class ourselves lets the opt-in apply
 *  without a reload; we only ever remove a class we added. */
function applyChibiThumb() {
  if (typeof document === 'undefined') return;
  // 原生菜单由宿主提供选项与事件，只装饰确认为推理等级的单选组。
  for (const [group, slider] of sliders) {
    if (!chibiWanted || !group.isConnected) {
      slider.dispose();
      sliders.delete(group);
    }
  }
  if (chibiWanted) {
    for (const menu of document.querySelectorAll('[role="menu"]')) {
      const options = [...menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
      if (options.length < 2 || !options.every(option => /^(off|none|minimal|low|medium|high|max|xhigh)$/i.test(option.textContent?.trim() || ''))) continue;
      const group = options[0].parentElement;
      if (group && !sliders.has(group) && options.every(option => option.parentElement === group)) {
        sliders.set(group, mountReasoningSlider(group, options, true));
      }
    }
  }
  for (const effort of document.querySelectorAll('.re-effort')) {
    const injected = effort.getAttribute(INJECTED_ATTR) === 'true';
    if (chibiWanted && !effort.classList.contains('is-chibi')) {
      effort.classList.add('is-chibi');
      effort.setAttribute(INJECTED_ATTR, 'true');
    } else if (!chibiWanted && injected) {
      effort.classList.remove('is-chibi');
      effort.removeAttribute(INJECTED_ATTR);
    }
  }
}

function scheduleChibiThumb() {
  if (disposed || !chibiWanted || thumbFrame) return;
  thumbFrame = requestAnimationFrame(() => {
    thumbFrame = 0;
    applyChibiThumb();
  });
}

function watchChibiThumb() {
  if (thumbObserver || typeof MutationObserver === 'undefined') return;
  thumbObserver = new MutationObserver(scheduleChibiThumb);
  thumbObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
}

function syncReasoningThumb(wanted) {
  if (disposed) return;
  chibiWanted = wanted === true;
  if (chibiWanted) watchChibiThumb();
  else {
    thumbObserver?.disconnect();
    thumbObserver = null;
    if (thumbFrame) cancelAnimationFrame(thumbFrame);
    thumbFrame = 0;
  }
  applyChibiThumb();
}

function syncDocumentMode(snapshot) {
  if (disposed) return;
  // Settings snapshots carry the persisted value under `value`; keeping the
  // projection here makes the document state authoritative for every visual
  // surface and prevents controls from drifting from their CSS scope.
  const value = snapshot?.value || snapshot || {};
  if (snapshot?.status === 'loading') return;
  const enabled = Boolean(value.enabled);
  const theme = value.theme === 'light' ? 'light' : 'dark';
  const powerMode = value.powerMode === 'low-power' ? 'low-power' : 'normal';
  const root = document.documentElement;

  if (enabled) {
    root.setAttribute('data-dsh-fairy-visual', '');
    root.setAttribute(THEME_ATTR, theme);
    root.setAttribute(ACCENT_ATTR, ['mist-silver', 'soft-lilac'].includes(value.accent) ? value.accent : 'mist-silver');
    root.setAttribute(MODE_ATTR, 'hdd');
    root.setAttribute(POWER_MODE_ATTR, powerMode);
    // Opt-in sprite thumb for the reasoning slider; the plain knob is the
    // reference default, so the attribute is only written when asked for.
    if (value.chibiThumb === true) root.setAttribute(CHIBI_THUMB_ATTR, 'true');
    else root.removeAttribute(CHIBI_THUMB_ATTR);
    syncReasoningThumb(value.chibiThumb === true);
  } else {
    root.removeAttribute('data-dsh-fairy-visual');
    root.removeAttribute(THEME_ATTR);
    root.removeAttribute(ACCENT_ATTR);
    root.removeAttribute(MODE_ATTR);
    root.removeAttribute(POWER_MODE_ATTR);
    root.removeAttribute(CHIBI_THUMB_ATTR);
    syncReasoningThumb(false);
  }
}

return {
  syncDocumentMode,
  dispose() {
    disposed = true;
    thumbObserver?.disconnect();
    thumbObserver = null;
    if (thumbFrame) cancelAnimationFrame(thumbFrame);
    thumbFrame = 0;
    chibiWanted = false;
    applyChibiThumb();
    document.documentElement.removeAttribute(CHIBI_THUMB_ATTR);
    document.documentElement.removeAttribute(ACCENT_ATTR);
  },
};
}
