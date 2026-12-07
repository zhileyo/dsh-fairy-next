// 定位层复用现有眼睛运行时；拖动只改自身 transform，不使整页样式失效。
const POSITION_KEY = 'dsh-fairy:floating-position';
const GAP = 8;
const SNAP = 64;
type Point = { x: number; y: number };
type Region = { left: number; top: number; right: number; bottom: number };
type Placement = { x: number; y: number; edgeX: 'left' | 'right' | null; edgeY: 'top' | 'bottom' | null };
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export function mountFloatingMascot(stage: HTMLElement, getSurface: () => HTMLElement | null, getObstacles: () => Element[]) {
  let disposed = false;
  let placement: Placement | null = null;
  try {
    const saved = JSON.parse(localStorage.getItem(POSITION_KEY) || 'null');
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      placement = { x: clamp(saved.x, 0, 1), y: clamp(saved.y, 0, 1),
        edgeX: ['left', 'right'].includes(saved.edgeX) ? saved.edgeX : null,
        edgeY: ['top', 'bottom'].includes(saved.edgeY) ? saved.edgeY : null };
    }
  } catch {}
  let region: Region;
  let obstacles: DOMRect[] = [];
  let current: Point = { x: 0, y: 0 };
  let size = 128;
  let frame = 0;
  let observer: ResizeObserver | null = null;
  let watched: Element[] = [];
  let animation: Animation | null = null;
  let drag: { id: number; start: Point; origin: Point; region: Region; obstacles: DOMRect[]; moved: boolean } | null = null;
  let menu: HTMLDivElement | null = null;
  let menuPoint: Point | null = null;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'dsh-fairy-floating-handle';
  handle.setAttribute('aria-label', 'Fairy 状态浮球，拖动移动，方向键调整，右键恢复位置');
  handle.setAttribute('aria-haspopup', 'menu');
  handle.setAttribute('aria-expanded', 'false');
  handle.title = '拖动移动 · 方向键调整 · 右键恢复位置';
  stage.appendChild(handle);

  const bounds = (r: Region) => ({
    left: r.left + GAP, top: r.top + GAP,
    right: Math.max(r.left + GAP, r.right - size - GAP),
    bottom: Math.max(r.top + GAP, r.bottom - size - GAP),
  });
  const constrain = (p: Point, r = region): Point => {
    const b = bounds(r);
    return { x: clamp(p.x, b.left, b.right), y: clamp(p.y, b.top, b.bottom) };
  };
  const hits = (p: Point, blocks = obstacles) => blocks.some((r) =>
    p.x < r.right + GAP && p.x + size > r.left - GAP &&
    p.y < r.bottom + GAP && p.y + size > r.top - GAP);
  const avoid = (p: Point, r = region, blocks = obstacles): Point => {
    const point = constrain(p, r);
    if (!hits(point, blocks)) return point;
    // 对完整方形检查输入坞和控制区，候选落点选最近的可用位置。
    const b = bounds(r);
    const candidates: Point[] = [];
    for (const block of blocks) {
      candidates.push(
        constrain({ x: block.left - size - GAP, y: point.y }, r),
        constrain({ x: block.right + GAP, y: point.y }, r),
        constrain({ x: point.x, y: block.top - size - GAP }, r),
        constrain({ x: point.x, y: block.bottom + GAP }, r),
      );
    }
    for (const x of [b.left, b.right]) {
      for (const y of [point.y, b.top, (b.top + b.bottom) / 2, b.bottom]) candidates.push({ x, y });
    }
    return candidates.filter((c) => !hits(c, blocks)).sort((a, b) =>
      Math.hypot(a.x - point.x, a.y - point.y) - Math.hypot(b.x - point.x, b.y - point.y))[0] || point;
  };
  const paint = () => {
    frame = 0;
    stage.style.transform = `translate3d(${Math.round(current.x)}px,${Math.round(current.y)}px,0)`;
  };
  const schedulePaint = () => { if (!frame) frame = requestAnimationFrame(paint); };
  const move = (p: Point, animate = false) => {
    animation?.cancel();
    const from = current;
    current = p;
    if (frame) cancelAnimationFrame(frame);
    paint();
    if (animate && !motion.matches && stage.animate) {
      animation = stage.animate([
        { transform: `translate3d(${from.x}px,${from.y}px,0)` },
        { transform: `translate3d(${p.x}px,${p.y}px,0)` },
      ], { duration: 170, easing: 'cubic-bezier(.2,.9,.25,1)' });
    }
  };
  const remember = () => {
    const b = bounds(region);
    placement = {
      x: (current.x - b.left) / (b.right - b.left || 1),
      y: (current.y - b.top) / (b.bottom - b.top || 1),
      edgeX: Math.abs(current.x - b.left) < 1 ? 'left' : Math.abs(current.x - b.right) < 1 ? 'right' : null,
      edgeY: Math.abs(current.y - b.top) < 1 ? 'top' : Math.abs(current.y - b.bottom) < 1 ? 'bottom' : null,
    };
    try { localStorage.setItem(POSITION_KEY, JSON.stringify(placement)); } catch {}
  };
  const readGeometry = () => {
    const surface = getSurface();
    const rect = surface?.getBoundingClientRect();
    size = stage.offsetWidth || 128;
    // 使用宿主语义区域，顶部不侵入会话标题；窄窗无法容纳时回落到可见视口。
    region = {
      left: clamp(rect?.left || 0, 0, Math.max(0, innerWidth - size - GAP * 2)),
      top: clamp(rect?.top || 56, 0, Math.max(0, innerHeight - size - GAP * 2)),
      right: Math.min(innerWidth, rect && rect.width >= size + GAP * 2 ? rect.right : innerWidth),
      bottom: innerHeight,
    };
    const elements = getObstacles().filter((el) => el && el.isConnected && el.getClientRects().length);
    obstacles = elements.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    const next = [surface, ...elements].filter(Boolean) as Element[];
    if (observer && (next.length !== watched.length || next.some((el, i) => el !== watched[i]))) {
      observer.disconnect();
      next.forEach((el) => observer!.observe(el));
      watched = next;
    }
  };
  const reflow = () => {
    frame = 0;
    if (disposed || drag) return;
    readGeometry();
    const b = bounds(region);
    const target = placement ? {
      x: placement.edgeX === 'left' ? b.left : placement.edgeX === 'right' ? b.right : b.left + placement.x * (b.right - b.left),
      y: placement.edgeY === 'top' ? b.top : placement.edgeY === 'bottom' ? b.bottom : b.top + placement.y * (b.bottom - b.top),
    } : { x: b.left, y: (b.top + b.bottom) / 2 };
    move(avoid(target));
    stage.setAttribute('data-floating-ready', 'true');
    if (stage.dataset.fairyRouteHidden === 'true' || stage.dataset.visible !== 'true') closeMenu(false);
    else if (menuPoint) positionMenu(menuPoint);
  };
  const scheduleReflow = () => { if (!frame && !disposed && !drag) frame = requestAnimationFrame(reflow); };
  const snap = (p: Point): Point => {
    const b = bounds(region);
    return {
      x: p.x - b.left <= SNAP ? b.left : b.right - p.x <= SNAP ? b.right : p.x,
      y: p.y - b.top <= SNAP ? b.top : b.bottom - p.y <= SNAP ? b.bottom : p.y,
    };
  };
  const detachDrag = () => {
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    window.removeEventListener('blur', cancelDrag);
    if (drag) { try { handle.releasePointerCapture(drag.id); } catch {} }
    drag = null;
    stage.removeAttribute('data-floating-dragging');
  };
  const cancelDrag = () => {
    if (!drag) return;
    const origin = drag.origin;
    detachDrag();
    move(origin);
    scheduleReflow();
  };
  const onMove = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.start.x, dy = event.clientY - drag.start.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    event.preventDefault();
    current = avoid({ x: drag.origin.x + dx, y: drag.origin.y + dy }, drag.region, drag.obstacles);
    stage.setAttribute('data-floating-dragging', 'true');
    schedulePaint();
  };
  const onUp = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return;
    const moved = drag.moved;
    detachDrag();
    if (moved) {
      readGeometry();
      move(avoid(snap(current)), true);
      remember();
    }
    if (!moved) scheduleReflow();
  };
  const onCancel = (event: PointerEvent) => { if (drag?.id === event.pointerId) cancelDrag(); };
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0 || !event.isPrimary || drag) return;
    event.preventDefault();
    handle.focus({ preventScroll: true });
    closeMenu(false);
    animation?.cancel();
    readGeometry();
    drag = { id: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: { ...current },
      region: { ...region }, obstacles: [...obstacles], moved: false };
    try { handle.setPointerCapture(event.pointerId); } catch {}
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('blur', cancelDrag);
  };
  const closeMenu = (focus = true) => {
    menu?.remove();
    menu = null;
    menuPoint = null;
    handle.setAttribute('aria-expanded', 'false');
    if (focus && !disposed) handle.focus({ preventScroll: true });
  };
  const positionMenu = (p: Point) => {
    if (!menu) return;
    menu.style.left = `${clamp(p.x, GAP, Math.max(GAP, innerWidth - menu.offsetWidth - GAP))}px`;
    menu.style.top = `${clamp(p.y, GAP, Math.max(GAP, innerHeight - menu.offsetHeight - GAP))}px`;
  };
  const openMenu = (p: Point) => {
    cancelDrag();
    closeMenu(false);
    menuPoint = p;
    menu = document.createElement('div');
    menu.className = 'dsh-fairy-floating-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Fairy 浮球');
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.setAttribute('role', 'menuitem');
    reset.textContent = '恢复位置';
    reset.onclick = () => {
      placement = null;
      try { localStorage.removeItem(POSITION_KEY); } catch {}
      closeMenu();
      reflow();
    };
    menu.appendChild(reset);
    document.body.appendChild(menu);
    handle.setAttribute('aria-expanded', 'true');
    positionMenu(p);
    reset.focus();
  };
  const onContext = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    openMenu({ x: event.clientX, y: event.clientY });
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10') || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      openMenu({ x: current.x + size, y: current.y });
      return;
    }
    if (event.key === 'Escape' && drag) {
      event.preventDefault();
      event.stopPropagation();
      cancelDrag();
      return;
    }
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    readGeometry();
    const step = event.shiftKey ? 24 : 8;
    move(avoid({ x: current.x + delta[0] * step, y: current.y + delta[1] * step }));
    remember();
  };
  const onOutside = (event: PointerEvent) => {
    if (menu && !menu.contains(event.target as Node) && event.target !== handle) closeMenu(false);
  };
  const onMenuKey = (event: KeyboardEvent) => {
    if (!menu || !menu.contains(event.target as Node)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
    } else if (event.key === 'Tab') closeMenu(false);
  };
  const onVisibility = () => { if (document.hidden) { cancelDrag(); closeMenu(false); } else scheduleReflow(); };
  const onResize = () => { cancelDrag(); scheduleReflow(); };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== POSITION_KEY) return;
    try {
      const next = JSON.parse(event.newValue || 'null');
      placement = next && Number.isFinite(next.x) && Number.isFinite(next.y) ? {
        x: clamp(next.x, 0, 1), y: clamp(next.y, 0, 1),
        edgeX: ['left', 'right'].includes(next.edgeX) ? next.edgeX : null,
        edgeY: ['top', 'bottom'].includes(next.edgeY) ? next.edgeY : null,
      } : null;
    } catch { placement = null; }
    scheduleReflow();
  };
  const onMotion = () => { if (motion.matches) animation?.cancel(); };
  handle.addEventListener('pointerdown', onDown);
  handle.addEventListener('contextmenu', onContext);
  handle.addEventListener('keydown', onKey);
  handle.addEventListener('lostpointercapture', onCancel);
  window.addEventListener('resize', onResize);
  window.addEventListener('storage', onStorage);
  window.addEventListener('dsh-fairy-mascot-geometry', scheduleReflow);
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onMenuKey, true);
  document.addEventListener('visibilitychange', onVisibility);
  motion.addEventListener('change', onMotion);
  observer = typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleReflow) : null;
  // 只重测结构/区域属性变化，跳过眼睛逐帧 SVG 属性，避免流式输出造成高频布局读取。
  const mutations = new MutationObserver((records) => {
    if (stage.dataset.fairyRouteHidden === 'true' || stage.dataset.visible !== 'true') {
      cancelDrag();
      closeMenu(false);
    }
    const anchors = '[data-slot="main.conversation"],[data-phase="hero"],[data-phase="active"],[data-composer-seat],[data-composer-card],[data-dsh-fairy-mascot-scale-base],[data-dsh-fairy-mascot-animation-speed-base],[data-slot="conversation.session.header"]';
    if (records.some((record) => record.type === 'attributes' ? record.target === stage :
      [...record.addedNodes, ...record.removedNodes].some((node) => node instanceof Element &&
        !stage.contains(node) && (node.matches(anchors) || node.querySelector(anchors))))) scheduleReflow();
  });
  mutations.observe(document.body, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['data-fairy-route-hidden', 'data-visible', 'data-dsh-fairy-conversation-phase'] });
  reflow();
  return () => {
    disposed = true;
    detachDrag();
    animation?.cancel();
    if (frame) cancelAnimationFrame(frame);
    closeMenu(false);
    observer?.disconnect();
    mutations.disconnect();
    handle.remove();
    stage.style.removeProperty('transform');
    stage.removeAttribute('data-floating-ready');
    handle.removeEventListener('pointerdown', onDown);
    handle.removeEventListener('contextmenu', onContext);
    handle.removeEventListener('keydown', onKey);
    handle.removeEventListener('lostpointercapture', onCancel);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('dsh-fairy-mascot-geometry', scheduleReflow);
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onMenuKey, true);
    document.removeEventListener('visibilitychange', onVisibility);
    motion.removeEventListener('change', onMotion);
  };
}

export const FLOATING_CSS = `
.dsh-fairy-stage[data-mascot-mode="floating"]{left:0;top:0;width:128px;height:128px;padding:0;justify-content:initial;align-items:initial;transform:none;transform-origin:center;transition:opacity 200ms ease,visibility 0s linear 200ms}
.dsh-fairy-stage[data-mascot-mode="floating"][data-visible="true"]{transition:opacity 200ms ease,visibility 0s}
.dsh-fairy-stage[data-mascot-mode="floating"]:not([data-floating-ready="true"]){opacity:0;visibility:hidden}
.dsh-fairy-stage[data-mascot-mode="floating"]>[data-dsh-fairy-mascot-root="true"]{top:0;width:100%;height:100%}
.dsh-fairy-stage[data-mascot-mode="floating"] .dsh-fairy-halo-layer,
.dsh-fairy-stage[data-mascot-mode="floating"] .dsh-fairy-pulse-layer{display:none}
.dsh-fairy-floating-handle{position:absolute;inset:0;border:0;border-radius:50%;padding:0;background:transparent;color:inherit;pointer-events:auto;cursor:grab;touch-action:none;z-index:100000}
.dsh-fairy-stage[data-visible="false"] .dsh-fairy-floating-handle,
.dsh-fairy-stage[data-fairy-route-hidden="true"] .dsh-fairy-floating-handle{pointer-events:none;visibility:hidden}
.dsh-fairy-floating-handle:focus-visible{outline:2px solid var(--dsw-alias-label-primary,#e5e7eb);outline-offset:2px}
.dsh-fairy-stage[data-floating-dragging="true"]{will-change:transform}
.dsh-fairy-stage[data-floating-dragging="true"] .dsh-fairy-floating-handle{cursor:grabbing}
.dsh-fairy-floating-menu{position:fixed;z-index:100010;padding:4px;border:1px solid var(--dsw-alias-border-l1,#697480);border-radius:8px;background:var(--dsw-alias-bg-overlay,#182029);color:var(--dsw-alias-label-primary,#e5e7eb);box-shadow:0 4px 18px #0003;font-family:inherit;font-size:14px}
.dsh-fairy-floating-menu button{display:block;min-width:100px;min-height:36px;padding:6px 12px;border:0;border-radius:4px;background:transparent;color:inherit;font:inherit;cursor:pointer}
.dsh-fairy-floating-menu button:hover,.dsh-fairy-floating-menu button:focus-visible{background:var(--dsw-alias-interactive-bg-hover,#526071);outline:2px solid currentColor;outline-offset:-2px}
@media(max-width:1180px){.dsh-fairy-stage[data-mascot-mode="floating"]{width:112px;height:112px}}
@media(max-width:820px){.dsh-fairy-stage[data-mascot-mode="floating"]{width:84px;height:84px}}
@media(prefers-reduced-motion:reduce){.dsh-fairy-stage[data-mascot-mode="floating"],.dsh-fairy-stage[data-mascot-mode="floating"][data-visible="true"],.dsh-fairy-stage[data-mascot-mode="floating"][data-fairy-route-hidden="true"]{transition:none!important}}
`;
