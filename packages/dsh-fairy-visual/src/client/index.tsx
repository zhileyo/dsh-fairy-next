import { Controller } from './controller';
import { deploymentView } from './deployment-state';
import { createPluginUpdates } from './plugin-updates';
import { injectThemeFallbacks } from './theme-fallbacks';
import { registerReasoningMenu } from './reasoning-menu';
import type { FairyClientContext, SettingsSnapshot } from '../../../dsh-fairy-contracts/client-services';
import React from 'react';
import { jsx, jsxs } from 'react/jsx-runtime';
import { createFairyDiagnostics } from '../../../dsh-fairy-contracts/client-diagnostics.cjs';
import * as clientModule0 from './constants';
const { SETTINGS_NAMESPACE, STYLE_ID, MODE_ATTR, POWER_MODE_ATTR, THEME_ATTR, POWER_TOGGLE_WIDTH, POWER_TOGGLE_HEIGHT, DEFAULT } = clientModule0;
const IDENTITY_SETTINGS_NAMESPACE = 'fairy-identity';
const PERSONA_SETTINGS_NAMESPACE = 'fairy-persona';
import * as clientModule1 from './utils';
const { createDocumentModeProjection } = clientModule1;
import clientModule2 from './scope-shim';
const { createSettingsHandle } = clientModule2;
import clientModule3 from './session-source';
const { createSessionSource } = clientModule3;
import * as clientModule4 from './style';
const { injectStyles } = clientModule4;
import clientModule5 from './composer-dock';
const { mountComposerDock } = clientModule5;
import clientModule6 from './lifecycle';
const { createLifecycleScope, claimSingleton } = clientModule6;
import clientModule7 from './dom-observer-manager';
const { createManagedMutationObserver, getDomObserverManager } = clientModule7;
import clientModule8 from './mascot-runtime';
import { mountFloatingMascot } from './mascot-floating';
const { createMascotRuntime } = clientModule8;
import semanticMarkersManager from './semantic-markers-manager';
import sidebarGeometryManager from './sidebar-geometry-manager';
import scrollbarsManager from './scrollbars-manager';
import heroProjectionManager from './hero-projection-manager';
import clientModule9 from './controller-lifecycle';
const { ownControllerLifecycle, disposeControllerLifecycle } = clientModule9;
import clientModule10 from './stage-lifecycle';
const { claimStageGeometryLifecycle } = clientModule10;
import clientModule11 from './content-fade';
const { claimContentFadeLifecycle } = clientModule11;
import clientModule12 from './mascot-lifecycle';
const { claimMascotLifecycle } = clientModule12;
import clientModule13 from './brand-sidebar-geometry';
const { claimBrandSidebarGeometry } = clientModule13;
import clientModule14 from './power-mode';
const { claimPowerModeGeometry } = clientModule14;
import clientModule15 from './selection-guard';
const { createSelectionGuard } = clientModule15;
import clientModule16 from './mascot-scale-control';
const { scheduleMascotScale, MASCOT_GEOMETRY_EVENT } = clientModule16;
import clientModule17 from './settings-write';
const { saveControllerSetting } = clientModule17;
import clientModule18 from './surface-utils';
const { mutationTouchesSurface } = clientModule18;
import clientModule19 from './settings-normalizer';
const { migrateVisualSettings, normalizeSetting } = clientModule19;
import clientModule20 from './visual-transitions';
const { createVisualTransitions } = clientModule20;
import clientModule21 from './dom-adapter';
const {
  OFFICIAL_SELECTORS,
  OFFICIAL_ATTRIBUTES,
  rootSlot,
  sidebar,
  conversation,
  conversationScroll,
  anyPhase,
  composerSeat,
  composerCard,
  conversationComposerDock,
  chatFlows,
  balanceAction,
  sidebarResizeHandle,
  reportMissingCapabilities,
} = clientModule21;

function createVisualConsumer() {
// 密钥草稿只随插件保留在内存；关闭宿主设置不会销毁编辑内容。
const settingsMemory = new Map<string, any>();
function useSettingsMemory<T>(key: string, initial: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = React.useState<T>(() => settingsMemory.has(key) ? settingsMemory.get(key) : initial);
  const current = React.useRef(value);
  current.current = value;
  const update = React.useCallback((next: React.SetStateAction<T>) => {
    const resolved = typeof next === 'function' ? (next as (value: T) => T)(current.current) : next;
    current.current = resolved;
    settingsMemory.set(key, resolved);
    setValue(resolved);
  }, [key]);
  return [value, update];
}
const modeProjection = createDocumentModeProjection();
const { syncDocumentMode } = modeProjection;
const visualTransitions = createVisualTransitions({ rootSlot, modeAttr: MODE_ATTR, conversation, anyPhase, composerSeat, composerCard });
const mascotRuntime = createMascotRuntime();
const diagnostics = createFairyDiagnostics('dsh-fairy-visual');

    /* The mascot runtime is isolated from React and owns only its visual lifecycle. */
    

    const { SidebarBoardCutout } = sidebarGeometryManager.install();
    const { HddOverlayScrollbars } = scrollbarsManager.install();

    function HddBackgroundFxHost({ enabled }) {
      React.useLayoutEffect(() => {
        if (!enabled || !document.body) return undefined;
        const host = document.createElement('div');
        host.className = 'dsh-hdd-background-host';
        host.setAttribute('data-dsh-fairy-background-host', 'true');
        host.setAttribute('aria-hidden', 'true');
        const fx = document.createElement('div');
        fx.className = 'dsh-hdd-fx';
        for (const variant of ['a', 'b', 'c']) {
          const glow = document.createElement('div');
          glow.className = `dsh-hdd-glow dsh-hdd-glow-${variant}`;
          fx.appendChild(glow);
        }
        host.appendChild(fx);
        document.body.insertBefore(host, document.body.firstElementChild);
        return () => host.remove();
      }, [enabled]);
      return null;
    }

    const useController = (controller) => React.useSyncExternalStore<any>(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
    const save = saveControllerSetting;

    function Toggle({ controller }) {
      const state = useController(controller);
      const on = state.settings.enabled;
      const theme = state.settings.theme === 'light' ? 'light' : 'dark';
      return jsxs('div', {
        className: 'dsh-fairy-toggle-group',
        role: 'group',
        'aria-label': 'H.D.D 视觉控制',
        children: [
          jsxs('button', {
            type: 'button',
            className: 'dsh-fairy-toggle',
            'data-on': String(on),
            'aria-pressed': String(on),
            'aria-label': on ? '关闭 H.D.D 视觉' : '启用 H.D.D 视觉',
            onClick: () => save(controller, 'enabled', !on),
            children: [jsx('span', { className: 'dsh-fairy-dot' }), 'H.D.D'],
          }),
          jsx('button', {
            type: 'button',
            className: 'dsh-fairy-theme-toggle',
            'data-theme': theme,
            'aria-label': theme === 'dark' ? '切换到日间模式' : '切换到夜间模式',
            title: theme === 'dark' ? '切换到日间模式' : '切换到夜间模式',
            onClick: () => save(controller, 'theme', theme === 'dark' ? 'light' : 'dark'),
            children: jsx('span', { className: 'dsh-fairy-theme-icon', 'aria-hidden': 'true' }),
          }),
        ],
      });
    }

    const { HeroToggleHost, HeroHost, ActiveComposerPlaceholder } = heroProjectionManager.install(null, { Toggle, useController });

    function FairyMarkEye() {
      return jsxs('span', {
        className: 'dsh-fairy-mark-eye',
        'aria-hidden': 'true',
        children: ['top', 'right', 'bottom', 'left'].map((side) => jsx('span', { className: 'dsh-fairy-mark-brow', 'data-side': side }, side)),
      });
    }

    function FairyMarkCopy() {
      return jsxs('span', {
        className: 'dsh-fairy-mark-copy',
        children: [
          jsx('span', { className: 'dsh-fairy-mark-title', children: 'Fairy' }),
          jsx('span', { className: 'dsh-fairy-mark-sub', children: 'Ⅲ型总序式集成泛用人工智能' }),
        ],
      });
    }

    function FairyMark({ controller }) {
      const state = useController(controller);
      const on = state.settings.enabled;
      const markRef = React.useRef(null);
      const glitchTimers = React.useRef(new Set<any>());
      const glitchToken = React.useRef(0);

      React.useEffect(() => () => {
        glitchToken.current += 1;
        glitchTimers.current.forEach((timer) => clearTimeout(timer));
        glitchTimers.current.clear();
        const mark = markRef.current;
        if (mark) {
          mark.removeAttribute('data-glitch');
          ['--dsh-fairy-mark-g-x', '--dsh-fairy-mark-thread-x', '--dsh-fairy-mark-thread-2-x', '--dsh-fairy-mark-thread-3-x', '--dsh-fairy-mark-s1-x', '--dsh-fairy-mark-s2-x', '--dsh-fairy-mark-s3-x'].forEach((name) => mark.style.removeProperty(name));
        }
      }, []);

      const clearGlitch = () => {
        glitchTimers.current.forEach((timer) => clearTimeout(timer));
        glitchTimers.current.clear();
        const mark = markRef.current;
        if (!mark) return;
        mark.removeAttribute('data-glitch');
        ['--dsh-fairy-mark-g-x', '--dsh-fairy-mark-thread-x', '--dsh-fairy-mark-thread-2-x', '--dsh-fairy-mark-thread-3-x', '--dsh-fairy-mark-s1-x', '--dsh-fairy-mark-s2-x', '--dsh-fairy-mark-s3-x'].forEach((name) => mark.style.removeProperty(name));
      };
      const pulseGlitch = (mode) => {
        const mark = markRef.current;
        if (!mark) return;
        const random = (min, max) => min + Math.random() * (max - min);
        const next = { '--dsh-fairy-mark-g-x': `${random(-1.2, 1.2).toFixed(2)}px` };
        if (mode === 'blocks') {
          const polarity = Math.random() < .5 ? -1 : 1;
          for (let index = 1; index <= 3; index += 1) {
            const direction = index % 2 === 0 ? polarity : -polarity;
            next[`--dsh-fairy-mark-s${index}-x`] = `${(direction * random(4.2, 6.2)).toFixed(2)}px`;
          }
        } else {
          const offset = random(-9, 9);
          next['--dsh-fairy-mark-thread-x'] = `${offset.toFixed(2)}px`;
          next['--dsh-fairy-mark-thread-2-x'] = `${(-offset * .8).toFixed(2)}px`;
          next['--dsh-fairy-mark-thread-3-x'] = `${(offset * .45).toFixed(2)}px`;
        }
        Object.entries(next).forEach(([name, value]) => mark.style.setProperty(name, value));
        mark.setAttribute('data-glitch', mode);
      };
      const triggerGlitch = () => {
        clearGlitch();
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
        const token = ++glitchToken.current;
        const schedule = (delay, callback) => {
          const timer = setTimeout(() => {
            glitchTimers.current.delete(timer);
            if (token === glitchToken.current) callback();
          }, delay);
          glitchTimers.current.add(timer);
        };
        // Original sequence: two thread pulses, a 28ms handoff, then two block
        // pulses followed by four thread pulses, all with 40ms spacing.
        [['threads', 0], ['threads', 40], ['blocks', 68], ['blocks', 108], ['threads', 148], ['threads', 188], ['threads', 228], ['threads', 268]].forEach(([mode, delay]) => {
          schedule(delay, () => pulseGlitch(mode));
        });
        schedule(296, clearGlitch);
      };

      return jsxs('button', {
        ref: markRef,
        type: 'button',
        className: 'dsh-fairy-mark',
        'data-enabled': String(on),
        'data-on': String(state.settings.mascotVisible),
        'aria-pressed': String(state.settings.mascotVisible),
        'aria-label': state.settings.mascotVisible ? '隐藏 Fairy 主视觉' : '显示 Fairy 主视觉',
        onPointerDown: (event) => event.stopPropagation(),
        onMouseDown: (event) => event.stopPropagation(),
        onTouchStart: (event) => event.stopPropagation(),
        onClick: (event) => {
          event.preventDefault();
          event.stopPropagation();
          const nextVisible = !state.settings.mascotVisible;
          triggerGlitch();
          save(controller, 'mascotVisible', nextVisible);
        },
        children: [
          jsx(FairyMarkEye, {}),
          jsx(FairyMarkCopy, {}),
          ...[1, 2, 3].map((index) => jsxs('span', { className: 'dsh-fairy-mark-glitch-slice', 'data-slice': String(index), 'aria-hidden': 'true', children: [jsx(FairyMarkEye, {}), jsx(FairyMarkCopy, {})] }, index)),
        ],
      });
    }
    const CHAT_SURFACE_SELECTOR = `${OFFICIAL_SELECTORS.chatFlow}, ${OFFICIAL_SELECTORS.conversationScroll}`;
    const STAGE_SURFACE_SELECTOR = OFFICIAL_SELECTORS.conversation;
    const resolveStageSurface = () => anyPhase(conversation(document));
    const hasChatSurfaceMutation = (records) => records.some((record) => (record.type === 'attributes' && record.target.matches?.(CHAT_SURFACE_SELECTOR)) || [...record.addedNodes, ...record.removedNodes].some((node) => node.nodeType === 1 && (node.matches?.(CHAT_SURFACE_SELECTOR) || node.querySelector?.(CHAT_SURFACE_SELECTOR))));
    const hasStageSurfaceMutation = (records) => records.some((record) => [...record.addedNodes, ...record.removedNodes].some((node) => node.nodeType === 1 && (node.matches?.(STAGE_SURFACE_SELECTOR) || node.querySelector?.(STAGE_SURFACE_SELECTOR))));

    // Lifecycle: Fairy mascot runtime
    // Owner: stage node
    // Contract: lifecycle-ownership.json#owners[subsystem=Fairy mascot runtime]
    function Stage({ state }) {
      const stageRef = React.useRef(null);
      const mascotOwnerRef = React.useRef(null);
      const enabled = state.settings.enabled;
      const visible = enabled && state.settings.mascotVisible;
      // 空白对话也可能已有 ID；首次发送和已有消息才进入会话浮球。
      const floating = state.settings.mascotFloating && (state.lifecycle === 'running' || state.lifecycle === 'completed');
      const visibleRef = React.useRef(visible);
      const fadeLifecycleRef = React.useRef(null);
      const routeHiddenRef = React.useRef(false);
      visibleRef.current = visible;

      React.useLayoutEffect(() => {
        const stageNode = stageRef.current;
        if (!stageNode) return;
        const owner = { stage: stageNode, active: true };
        mascotOwnerRef.current = owner;
        const lifecycle = claimMascotLifecycle(stageNode);
        lifecycle.add(() => {
          owner.active = false;
          if (mascotOwnerRef.current === owner) mascotOwnerRef.current = null;
          mascotRuntime?.dispose?.(owner);
        }, 'mascot-runtime:owner-dispose');
        return () => lifecycle.dispose();
      }, []);

      React.useEffect(() => {
        const stageNode = stageRef.current;
        if (!stageNode) return;
        const owner = mascotOwnerRef.current;
        if (!owner?.active) return;
        stageNode.setAttribute('data-fairy-visual-active', visible ? 'true' : 'false');
        stageNode.setAttribute('data-fairy-state', state.activity);
        if (state.settings.powerMode === 'low-power') stageNode.setAttribute('data-fairy-low-power', 'true');
        else stageNode.removeAttribute('data-fairy-low-power');
        const mascot = mascotRuntime;
        mascot?.mount?.(stageNode, owner, state.settings.mascotAnimationSpeed);
        mascot?.setVisualActive?.(visible && !routeHiddenRef.current, owner);
      }, [visible, state.activity, state.settings.powerMode, state.settings.mascotAnimationSpeed]);

      // Route gate: the plugin and automation pages are not conversation
      // surfaces — the reference keeps the mascot eye on session and hero pages
      // only. The sidebar marks those pages with aria-current="page"; when the
      // marker appears, pause the mascot runtime and fade the stage out, and
      // restore both when the marker leaves.
      React.useEffect(() => {
        if (!enabled) return undefined;
        const stageNode = stageRef.current;
        if (!stageNode || typeof MutationObserver !== 'function') return undefined;
        let timer = 0;
        let disposed = false;
        const apply = () => {
          if (disposed) return;
          timer = 0;
          const modal = [...document.querySelectorAll('[role="dialog"]')].some((element) => {
            const style = getComputedStyle(element);
            return element.getClientRects().length > 0 && style.visibility !== 'hidden' && style.display !== 'none';
          });
          const offRoute = modal || Boolean(document.querySelector('[aria-current="page"]'));
          routeHiddenRef.current = offRoute;
          if (offRoute) {
            stageNode.setAttribute('data-fairy-route-hidden', 'true');
            mascotRuntime?.setVisualActive?.(false, mascotOwnerRef.current);
          } else {
            stageNode.removeAttribute('data-fairy-route-hidden');
            mascotRuntime?.setVisualActive?.(visibleRef.current, mascotOwnerRef.current);
          }
        };
        apply();
        const observer = createManagedMutationObserver(() => {
          // 流式回复会密集改 DOM，把可见性测量合并为一次，避免逐字扫描弹窗。
          if (!timer) timer = window.setTimeout(apply, 140);
        });
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current', 'class', 'hidden', 'open', 'role', 'aria-hidden'] });
        return () => {
          disposed = true;
          if (timer) clearTimeout(timer);
          observer.disconnect();
          routeHiddenRef.current = false;
          stageNode.removeAttribute('data-fairy-route-hidden');
        };
      }, [enabled]);

      React.useLayoutEffect(() => {
        if (!enabled) return undefined;
        return scheduleMascotScale(state.settings.mascotScale);
      }, [enabled, state.settings.mascotScale, floating]);

      React.useEffect(() => {
        if (!enabled || !floating || !stageRef.current) return;
        const lifecycle = claimSingleton(stageRef.current, 'floating-mascot', createLifecycleScope('floating-mascot'));
        lifecycle.add(mountFloatingMascot(stageRef.current, resolveStageSurface, () => {
          const scope = rootSlot(document) || document;
          return [
            composerSeat(scope),
            composerCard(scope),
            ...scope.querySelectorAll('[data-dsh-fairy-mascot-scale-base], [data-dsh-fairy-mascot-animation-speed-base], [data-dsh-fairy-voice-control], [data-slot="conversation.session.header"]'),
          ].filter(Boolean);
        }), 'floating-mascot:dispose');
        return () => lifecycle.dispose();
      }, [enabled, floating, state.sessionId]);

      // Lifecycle: stage geometry and content fade
      // Owner: stage node
      // Contract: lifecycle-ownership.json#owners[subsystem=stage geometry and content fade]
      React.useEffect(() => {
        if (!enabled || floating) return;
        const stageNode = stageRef.current;
        if (!stageNode) return;
        const lifecycle = claimStageGeometryLifecycle(stageNode);
        let surface = null;
        let resizeObserver = null;
        let structureObserver = null;

        const syncStageGeometry = () => {
          const rect = surface?.getBoundingClientRect();
          if (!rect || rect.width < 240 || rect.height < 1) return;
          stageNode.style.left = Math.round(rect.left) + 'px';
          stageNode.style.width = Math.round(rect.width) + 'px';
        };
        const scheduleStageGeometry = () => {
          if (!lifecycle.disposed) lifecycle.scheduleFrame('stage-geometry-sync', syncStageGeometry, 'stage-geometry:sync-frame');
        };
          const bindSurface = () => {
            const nextSurface = resolveStageSurface();
            if (nextSurface === surface) return;
            lifecycle.replaceBinding('stage-surface', () => resizeObserver?.disconnect(), 'stage-geometry:surface-resize-observer');
            resizeObserver?.disconnect();
            surface = nextSurface;
          if (typeof ResizeObserver === 'function' && surface) {
            resizeObserver = new ResizeObserver(scheduleStageGeometry);
            resizeObserver.observe(surface);
          }
          scheduleStageGeometry();
        };
        const scheduleSurfaceBind = () => {
          if (!lifecycle.disposed) lifecycle.scheduleFrame('stage-surface-bind', bindSurface, 'stage-geometry:bind-surface-frame');
        };

        bindSurface();
        if (typeof MutationObserver === 'function' && document.body) {
          structureObserver = createManagedMutationObserver((records) => {
            if (hasStageSurfaceMutation(records)) scheduleSurfaceBind();
          });
          structureObserver.observe(document.body, { childList: true, subtree: true });
        }
        window.addEventListener('resize', scheduleStageGeometry, { passive: true });
        const cleanup = () => {
          resizeObserver?.disconnect();
          structureObserver?.disconnect();
          window.removeEventListener('resize', scheduleStageGeometry);
          stageNode.style.removeProperty('left');
          stageNode.style.removeProperty('width');
        };
        lifecycle.add(cleanup, 'stage-geometry:restore-surface');
        return () => lifecycle.dispose();
      }, [enabled, state.sessionId, floating]);

      React.useEffect(() => {
        if (!enabled || floating) return;
        const stageNode = stageRef.current;
        if (!stageNode) return;
        const lifecycle = claimContentFadeLifecycle(stageNode);
        let revealFrame = 0;
        let resizeObserver = null;
        let structureObserver = null;
        let cleanupTimer = 0;
        let observedEye = null;
        let observedSurface = null;
        let surface = null;

        const cancelFrames = () => {
          if (revealFrame) cancelAnimationFrame(revealFrame);
          revealFrame = 0;
        };
        const cancelCleanup = () => {
          if (!cleanupTimer) return;
          clearTimeout(cleanupTimer);
          cleanupTimer = 0;
        };
        const restoreSurface = () => {
          if (!surface) return;
          surface.classList.remove('dsh-fairy-content-mask', 'dsh-fairy-content-fade');
          ['--dsh-fade-x', '--dsh-fade-y', '--dsh-fade-rx', '--dsh-fade-ry', '--dsh-fade-core', '--dsh-fade-soft-1', '--dsh-fade-soft-2', '--dsh-fade-soft-3'].forEach((name) => surface.style.removeProperty(name));
          surface = null;
        };
        const clearContentFade = (delayed = false) => {
          cancelFrames();
          surface?.classList.remove('dsh-fairy-content-fade');
          if (!delayed) {
            cancelCleanup();
            restoreSurface();
            return;
          }
          if (cleanupTimer) return;
          cleanupTimer = window.setTimeout(() => {
            cleanupTimer = 0;
            if (!visibleRef.current) restoreSurface();
          }, 360);
        };
        const scheduleContentFade = () => {
          if (!lifecycle.disposed) lifecycle.scheduleFrame('content-fade-sync', applyContentFade, 'content-fade:sync-frame');
        };
        const asFadePercent = (ratio) => Math.round(ratio * 1000) / 10 + '%';
        const applyContentFade = () => {
          const eye = stageNode.querySelector('#dsh-fairy-root');
          const nextSurface = conversationScroll(conversation(document));
          if (!visibleRef.current) return clearContentFade(true);
          if (!eye || !nextSurface) return clearContentFade();
          const hasActiveChatFlow = chatFlows(document).some((flow) => {
            const rect = flow.getBoundingClientRect();
            return flow.isConnected && rect.width > 0 && rect.height > 0;
          });
          if (!hasActiveChatFlow) return clearContentFade();
          cancelCleanup();
          if (surface !== nextSurface) {
            restoreSurface();
            surface = nextSurface;
            surface.classList.add('dsh-fairy-content-mask');
          }
          // The root contains SVG padding, halo and the oversized pulse layer.
          // The outer disc is the actual visible eye perimeter and is the only
          // geometry that should define the text occlusion core.
          const eyeBoundary = eye.querySelector('.dsh-fairy-outer-disc') || eye;
          const eyeRect = eyeBoundary.getBoundingClientRect();
          const eyeX = eyeRect.left + eyeRect.width * .5;
          const eyeY = eyeRect.top + eyeRect.height * .5;
          const surfaceRect = surface.getBoundingClientRect();
          const fadeFeatherX = Math.max(56, Math.min(76, eyeRect.width * .24));
          const fadeFeatherY = Math.max(46, Math.min(64, eyeRect.height * .20));
          const fadeRadiusX = Math.round(eyeRect.width * .5 + fadeFeatherX);
          const fadeRadiusY = Math.round(eyeRect.height * .5 + fadeFeatherY);
          // The fully occluded core is derived from the mascot's real rendered
          // perimeter, not from an arbitrary percentage of the outer fade. A
          // small margin keeps glyph antialiasing out from beneath the eye.
          const eyeBoundaryRatio = Math.min(.88, Math.max(
            eyeRect.width * .5 / fadeRadiusX,
            eyeRect.height * .5 / fadeRadiusY,
          ));
          const featherRatio = 1 - eyeBoundaryRatio;
          surface.style.setProperty('--dsh-fade-x', Math.round(eyeX - surfaceRect.left) + 'px');
          surface.style.setProperty('--dsh-fade-y', Math.round(eyeY - surfaceRect.top) + 'px');
          surface.style.setProperty('--dsh-fade-rx', fadeRadiusX + 'px');
          surface.style.setProperty('--dsh-fade-ry', fadeRadiusY + 'px');
          surface.style.setProperty('--dsh-fade-core', asFadePercent(eyeBoundaryRatio));
          surface.style.setProperty('--dsh-fade-soft-1', asFadePercent(eyeBoundaryRatio + featherRatio * .28));
          surface.style.setProperty('--dsh-fade-soft-2', asFadePercent(eyeBoundaryRatio + featherRatio * .58));
          surface.style.setProperty('--dsh-fade-soft-3', asFadePercent(eyeBoundaryRatio + featherRatio * .84));
          if (revealFrame) cancelAnimationFrame(revealFrame);
          revealFrame = requestAnimationFrame(() => {
            revealFrame = 0;
            if (visibleRef.current && surface?.isConnected) surface.classList.add('dsh-fairy-content-fade');
          });
          if (resizeObserver && (observedEye !== eyeBoundary || observedSurface !== surface)) {
            resizeObserver.disconnect();
            observedEye = eyeBoundary;
            observedSurface = surface;
            resizeObserver.observe(eyeBoundary);
            resizeObserver.observe(surface);
          }
        };

        if (typeof ResizeObserver === 'function') resizeObserver = new ResizeObserver(scheduleContentFade);

        if (typeof MutationObserver === 'function' && document.body) {
          structureObserver = createManagedMutationObserver((records) => {
            if (hasChatSurfaceMutation(records)) scheduleContentFade();
          });
          structureObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: [OFFICIAL_ATTRIBUTES.chatFlow, OFFICIAL_ATTRIBUTES.conversationScroll] });
        }
        window.addEventListener('resize', scheduleContentFade, { passive: true });
        window.addEventListener(MASCOT_GEOMETRY_EVENT, scheduleContentFade, { passive: true });
        fadeLifecycleRef.current = (nextVisible) => {
          if (nextVisible) {
            cancelCleanup();
            scheduleContentFade();
          } else {
            clearContentFade(true);
          }
        };
        scheduleContentFade();
        const cleanup = () => {
          fadeLifecycleRef.current = null;
          cancelFrames();
          resizeObserver?.disconnect();
          structureObserver?.disconnect();
          if (cleanupTimer) clearTimeout(cleanupTimer);
          restoreSurface();
          window.removeEventListener('resize', scheduleContentFade);
          window.removeEventListener(MASCOT_GEOMETRY_EVENT, scheduleContentFade);
        };
        lifecycle.add(cleanup, 'content-fade:restore-surface');
        return () => lifecycle.dispose();
      }, [enabled, state.sessionId, floating]);

      React.useEffect(() => {
        fadeLifecycleRef.current?.(visible);
      }, [visible]);

        return jsx('div', { ref: stageRef, className: 'dsh-fairy-root dsh-fairy-stage', hidden: !enabled, 'data-mascot-mode': floating ? 'floating' : 'stage', 'data-visible': String(visible), 'data-fairy-visual-active': visible ? 'true' : 'false', 'data-fairy-state': state.activity, 'data-fairy-low-power': state.settings.powerMode === 'low-power' ? 'true' : undefined, 'aria-hidden': floating && visible ? undefined : 'true' });
    }
    // The shell overlay survives sidebar column changes. Keeping the visual host here
    // preserves the original mascot DOM and its animation phase while the sidebar folds.
    function StageHost({ controller }) {
      const state = useController(controller);
      React.useLayoutEffect(() => {
        const lifecycle = claimSingleton(document, 'stage-host', createLifecycleScope('stage-host'));
        injectStyles();
        lifecycle.add(semanticMarkersManager.install(), 'stage-host:semantic-markers');
        lifecycle.add(mountComposerDock(controller), 'stage-host:composer-dock');
        return () => lifecycle.dispose();
      }, [controller]);
      return jsxs(React.Fragment, { children: [jsx(HddBackgroundFxHost, { enabled: state.settings.enabled }), jsx(SidebarBoardCutout, { enabled: state.settings.enabled }), jsx(HddOverlayScrollbars, { enabled: state.settings.enabled }), jsx(Stage, { state }), jsx(HeroHost, { controller }), jsx(ActiveComposerPlaceholder, { controller }), jsx(HeroToggleHost, { controller }), jsx(BrandHost, { controller }), jsx(PowerHost, { controller })] });
    }

    // Lifecycle: brand and power geometry
    // Owner: React host node
    // Contract: lifecycle-ownership.json#owners[subsystem=brand and power geometry]
    function BrandHost({ controller }) {
      const state = useController(controller);
      const hostRef = React.useRef(null);
      const enabled = state.settings.enabled;
      const [positioned, setPositioned] = React.useState(false);

      React.useEffect(() => {
        const host = hostRef.current;
        if (!host || !enabled) {
          setPositioned(false);
          return;
        }
        const lifecycle = claimBrandSidebarGeometry(host);
        let brand = null;
        let resizeObserver = null;
        let structureObserver = null;

        const syncBrandGeometry = () => {
          const next = sidebar(document)?.querySelector('[data-dsh-fairy-brand-anchor="true"]') || null;
          if (next !== brand) {
            lifecycle.replaceBinding('brand-node', () => resizeObserver?.disconnect(), 'brand-geometry:node-resize-observer');
            resizeObserver?.disconnect();
            brand = next;
            if (typeof ResizeObserver === 'function' && brand) {
              resizeObserver = new ResizeObserver(scheduleBrandGeometry);
              resizeObserver.observe(brand);
              if (brand.parentElement) resizeObserver.observe(brand.parentElement);
            }
          }
          if (!brand) {
            setPositioned(false);
            return;
          }
          const rect = brand.getBoundingClientRect();
          if (rect.width < 1 || rect.height < 1) {
            setPositioned(false);
            return;
          }
          host.style.left = Math.round(rect.left) + 'px';
          host.style.top = Math.round(rect.top + rect.height * .5 - 21) + 'px';
          setPositioned(true);
        };
        const scheduleBrandGeometry = () => {
          if (!lifecycle.disposed) lifecycle.scheduleFrame('brand-geometry-sync', syncBrandGeometry, 'brand-geometry:sync-frame');
        };

        syncBrandGeometry();
        if (typeof MutationObserver === 'function' && document.body) {
          structureObserver = createManagedMutationObserver((records) => {
            if (mutationTouchesSurface(records, `${OFFICIAL_SELECTORS.sidebar}, ${OFFICIAL_SELECTORS.sidebarBrandMark}, ${OFFICIAL_SELECTORS.newSession}`, ['aria-label', 'data-dsh-fairy-brand-anchor'])) scheduleBrandGeometry();
          });
          structureObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'data-dsh-fairy-brand-anchor'] });
        }
        window.addEventListener('resize', scheduleBrandGeometry, { passive: true });
        const cleanup = () => {
          resizeObserver?.disconnect();
          structureObserver?.disconnect();
          window.removeEventListener('resize', scheduleBrandGeometry);
          host.style.removeProperty('left');
          host.style.removeProperty('top');
        };
        lifecycle.add(cleanup, 'brand-geometry:restore-host');
        return () => lifecycle.dispose();
      }, [enabled]);

      return jsx('div', { ref: hostRef, className: 'dsh-fairy-brand-host', 'data-positioned': String(positioned), hidden: !enabled || !positioned, children: jsx(FairyMark, { controller }) });
    }

    function PowerToggle({ controller }) {
      const state = useController(controller);
      const on = state.settings.powerMode === 'low-power';
      return jsxs('button', {
        type: 'button',
        className: 'dsh-fairy-power-toggle',
        'data-on': String(on),
        'aria-pressed': String(on),
        'aria-label': on ? '关闭省电模式' : '开启省电模式',
        onClick: () => save(controller, 'powerMode', on ? 'normal' : 'low-power'),
        children: [jsx('span', { className: 'dsh-fairy-power-dot' }), on ? '省电模式' : '普通模式'],
      });
    }

    function PowerHost({ controller }) {
      const state = useController(controller);
      const hostRef = React.useRef(null);
      const [positioned, setPositioned] = React.useState(false);
      const enabled = state.settings.enabled;

      React.useLayoutEffect(() => {
        const host = hostRef.current;
        if (!host || !enabled) {
          setPositioned(false);
          return;
        }
        const lifecycle = claimPowerModeGeometry(host);
        let balance = null;
        let conversation = null;
        let resizeObserver = null;
        let structureObserver = null;

        const syncPowerGeometry = () => {
          const nextBalance = balanceAction(document);
          const nextConversation = resolveStageSurface();
          if (nextBalance !== balance || nextConversation !== conversation) {
            resizeObserver?.disconnect();
            balance = nextBalance;
            conversation = nextConversation;
            if (typeof ResizeObserver === 'function') {
              resizeObserver = new ResizeObserver(schedulePowerGeometry);
              if (balance) resizeObserver.observe(balance);
              if (conversation) resizeObserver.observe(conversation);
            }
          }
          if (!balance || !conversation) return setPositioned(false);
          const balanceRect = balance.getBoundingClientRect();
          const conversationRect = conversation.getBoundingClientRect();
          const dailyRow = balance.children[1];
          const amountRow = balance.children[2];
          if (!dailyRow || !amountRow) return setPositioned(false);
          const rectUnion = (nodes) => {
            const rects = nodes.map((node) => node?.getBoundingClientRect()).filter((rect) => rect && rect.width > 0 && rect.height > 0);
            if (!rects.length) return null;
            const left = Math.min(...rects.map((rect) => rect.left));
            const top = Math.min(...rects.map((rect) => rect.top));
            const right = Math.max(...rects.map((rect) => rect.right));
            const bottom = Math.max(...rects.map((rect) => rect.bottom));
            return { left, top, right, bottom, width: right - left, height: bottom - top };
          };
          const dailyRect = rectUnion([...dailyRow.children]) || rectUnion([dailyRow]);
          const amountRect = amountRow.getBoundingClientRect();
          if (!dailyRect || amountRect.width <= 0 || amountRect.height <= 0) return setPositioned(false);
          const left = Math.round(dailyRect.left + (dailyRect.width - POWER_TOGGLE_WIDTH) / 2);
          const top = Math.round(amountRect.top + (amountRect.height - POWER_TOGGLE_HEIGHT) / 2);
          const fitsExpandedSidebar = balanceRect.width >= 180 && left >= balanceRect.left + 8 && left + POWER_TOGGLE_WIDTH <= balanceRect.right - 4 && left + POWER_TOGGLE_WIDTH <= conversationRect.left - 4 && top >= balanceRect.top + 4 && top + POWER_TOGGLE_HEIGHT <= balanceRect.bottom - 4;
          if (!fitsExpandedSidebar || balanceRect.height < 26) return setPositioned(false);
          host.style.left = left + 'px';
          host.style.top = top + 'px';
          setPositioned(true);
        };
        const schedulePowerGeometry = () => {
          if (!lifecycle.disposed) lifecycle.scheduleFrame('power-geometry-sync', syncPowerGeometry, 'power-geometry:sync-frame');
        };

        syncPowerGeometry();
        if (typeof MutationObserver === 'function' && document.body) {
          structureObserver = createManagedMutationObserver((records) => {
            if (mutationTouchesSurface(records, `${OFFICIAL_SELECTORS.sidebar}, ${OFFICIAL_SELECTORS.conversation}, ${OFFICIAL_SELECTORS.balance}`)) schedulePowerGeometry();
          });
          structureObserver.observe(document.body, { childList: true, subtree: true });
        }
        window.addEventListener('resize', schedulePowerGeometry, { passive: true });
        const cleanup = () => {
          resizeObserver?.disconnect();
          structureObserver?.disconnect();
          window.removeEventListener('resize', schedulePowerGeometry);
          host.style.removeProperty('left');
          host.style.removeProperty('top');
        };
        lifecycle.add(cleanup, 'power-geometry:restore-host');
        return () => lifecycle.dispose();
      }, [enabled]);

      return jsx('div', { ref: hostRef, className: 'dsh-fairy-power-host', hidden: !enabled || !positioned, children: jsx(PowerToggle, { controller }) });
    }

    function useHddVisualMode() {
      const readMode = () => document.documentElement?.hasAttribute('data-dsh-fairy-visual') === true;
      const observerManager = getDomObserverManager(document);
      React.useEffect(() => {
        if (readMode()) observerManager.resume();
        else observerManager.suspend();
      });
      return React.useSyncExternalStore<any>((notify) => {
        if (typeof MutationObserver !== 'function' || !document.documentElement) return () => {};
        const observer = createManagedMutationObserver(notify);
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-dsh-fairy-visual'] });
        return () => observer.disconnect();
      }, readMode, readMode);
    }

    function SessionMetricsControl({ controller }) {
      const [open, setOpen] = React.useState(false);
      const [, setRevision] = React.useState(0);
      const buttonRef = React.useRef(null);
      const panelRef = React.useRef(null);
      const hdd = useHddVisualMode();
      const sessionState = React.useSyncExternalStore<any>(controller.subscribe, controller.getSnapshot);
      const readStats = () => conversationComposerDock()?.textContent?.trim().replace(/\s+/g, ' ') || '';
      const stats = readStats();
      const statItems = stats.split(/\s*\|\s*/).map((item) => item.trim()).filter(Boolean);
      React.useEffect(() => {
        if (!hdd) return undefined;
        const source = conversationComposerDock();
        if (!source || typeof MutationObserver !== 'function') return undefined;
        const observer = createManagedMutationObserver(() => setRevision((value) => value + 1));
        observer.observe(source, { childList: true, subtree: true, characterData: true });
        return () => observer.disconnect();
      }, [hdd]);
      React.useEffect(() => {
        if (!open) return undefined;
        panelRef.current?.focus();
        const onPointerDown = (event) => {
          if (buttonRef.current?.contains(event.target) || panelRef.current?.contains(event.target)) return;
          setOpen(false);
        };
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            setOpen(false);
            buttonRef.current?.focus();
          }
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown);
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true);
          document.removeEventListener('keydown', onKeyDown);
        };
      }, [open]);
      if (!hdd) return null;
      // A new (blank) session has nothing to report, and its dock carries no stats
      // text yet: stay out of the header until the session actually holds a turn.
      // The collapsed placeholder keeps the header run right-aligned (it owns the
      // auto margin) so the toggle group does not jump when stats appear.
      if (!sessionState || sessionState.lifecycle === 'idle') {
        return jsx('span', { className: 'dsh-fairy-session-metrics dsh-fairy-session-metrics-idle', 'data-dsh-fairy-session-metrics': 'idle' });
      }
      const panelId = 'dsh-fairy-session-metrics-panel';
      return jsxs('span', { className: 'dsh-fairy-session-metrics', children: [
        jsx('button', {
          ref: buttonRef,
          type: 'button',
          className: 'dsh-fairy-session-metrics-button',
          'aria-expanded': open,
          'aria-controls': panelId,
          onClick: () => setOpen((value) => !value),
          children: '统计',
        }),
        open ? jsx('div', { ref: panelRef, id: panelId, tabIndex: -1, onBlur: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }, className: 'dsh-fairy-session-metrics-panel', role: 'region', 'aria-label': '会话统计', children: statItems.length ? statItems.map((item, index) => jsx('div', { className: 'dsh-fairy-session-metrics-item', children: item }, `${index}:${item}`)) : '暂无会话统计' }) : null,
      ] });
    }

    /** One line of the Fairy console: title + hint on the left, switch on the right. */
    function SwitchRow({ title, hint, titleAttr, checked, onChange, disabled = false }) {
      return jsxs('label', {
        className: 'dsh-fairy-row',
        title: titleAttr,
        children: [
          jsxs('span', {
            className: 'dsh-fairy-row-text',
            children: [
              jsx('span', { className: 'dsh-fairy-row-title', children: title }),
              hint ? jsx('span', { className: 'dsh-fairy-row-hint', children: hint }) : null,
            ],
          }),
          jsx('input', { type: 'checkbox', className: 'dsh-fairy-switch', 'aria-label': title, checked, onChange, disabled }),
        ],
      });
    }

    /** Card shell: a titled group with hairline-separated rows inside. */
    function Card({ title, hint, wide, children }: { title?: string; hint?: string; wide?: boolean; children?: any }) {
      return jsxs('section', {
        className: wide ? 'dsh-fairy-card dsh-fairy-card--wide' : 'dsh-fairy-card',
        children: [
          title ? jsxs('header', {
            className: 'dsh-fairy-card-head',
            children: [
              jsx('h3', { className: 'dsh-fairy-card-title', children: title }),
              hint ? jsx('span', { className: 'dsh-fairy-card-hint', children: hint }) : null,
            ],
          }) : null,
          children,
        ],
      });
    }

    // 下拉选择跟随文案横排，长文本输入仍保留纵向编辑空间。
    function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children?: any }) {
      const id = React.useId();
      const descriptions = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
      const inline = React.isValidElement(children) && children.type === 'select';
      const copy = [
        jsx('span', { className: 'dsh-fairy-field-label', children: label }, 'label'),
        hint ? jsx('span', { id: `${id}-hint`, className: 'dsh-fairy-field-hint', children: hint }, 'hint') : null,
      ];
      return jsxs('label', {
        className: inline ? 'dsh-fairy-field dsh-fairy-field--select' : 'dsh-fairy-field',
        children: [
          inline ? jsx('span', { className: 'dsh-fairy-field-copy', children: copy }) : copy[0],
          React.isValidElement(children) ? React.cloneElement(children as React.ReactElement<any>, {
            'data-dsh-fairy-setting': label, 'aria-label': label, 'aria-invalid': error ? true : undefined,
            'aria-describedby': [((children as React.ReactElement<any>).props['aria-describedby'] || ''), descriptions].filter(Boolean).join(' ') || undefined,
            onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
              // 展开的原生菜单先处理 Escape，避免宿主弹窗同时收到关闭请求。
              if (inline && event.key === 'Escape' && event.currentTarget.matches(':open')) event.stopPropagation();
              (children as React.ReactElement<any>).props.onKeyDown?.(event);
            },
          }) : children,
          !inline ? copy[1] : null,
          error ? jsx('span', { id: `${id}-error`, className: 'dsh-fairy-field-hint', role: 'alert', children: error }) : null,
        ],
      });
    }

    function SettingsFooter({ status, hint, error, disabled, saving, onSave }: { status: string; hint: string; error?: boolean; disabled: boolean; saving: boolean; onSave: () => void }) {
      return jsxs('footer', { className: 'dsh-fairy-settings-footer', children: [
        jsxs('div', { className: 'dsh-fairy-save-copy', children: [
          jsx('p', { className: 'dsh-fairy-hint', role: error ? 'alert' : 'status', 'aria-live': 'polite', children: status }),
          jsx('p', { className: 'dsh-fairy-hint', children: hint }),
        ] }),
        jsx('div', { className: 'dsh-fairy-actions', children: jsx('button', { type: 'button', className: 'dsh-fairy-primary-action', disabled, onClick: onSave, children: saving ? '保存中…' : '保存更改' }) }),
      ] });
    }

    /** Host:port of a configured endpoint, for the collapsed card hints. */
    function safeHost(url) {
      try { return new URL(String(url)).host; } catch { return ''; }
    }

    /**
     * Disclosure for the parts of a card that are configured once and then
     * forgotten (endpoints, keys, the reference corpus). The settings panel is
     * only ~560px wide, so keeping these collapsed is what makes the page
     * readable at a glance.
     */
    function Details({ title, hint, open, children }) {
      return jsxs('details', {
        className: 'dsh-fairy-details',
        open: open === true,
        children: [
          jsxs('summary', {
            className: 'dsh-fairy-details-summary',
            children: [
              jsx('span', { className: 'dsh-fairy-details-title', children: title }),
              hint ? jsx('span', { className: 'dsh-fairy-details-hint', children: hint }) : null,
            ],
          }),
          jsx('div', { className: 'dsh-fairy-rows dsh-fairy-rows--padded', children }),
        ],
      });
    }

    function PluginUpdateRow({ updates }: { updates: ReturnType<typeof createPluginUpdates> }) {
      const state = React.useSyncExternalStore(updates.subscribe, updates.getSnapshot, updates.getSnapshot);
      return jsxs('div', { className: 'dsh-fairy-row dsh-fairy-update-row', children: [
        jsxs('div', { className: 'dsh-fairy-row-main', children: [
        jsx('div', { className: 'dsh-fairy-row-title', children: '插件更新' }),
        jsx('p', { className: 'dsh-fairy-row-hint', role: state.phase === 'error' ? 'alert' : 'status', children: `${state.installed ? `当前 ${state.installed} · ` : ''}${state.message}${state.step ? ` · ${state.step}` : ''}` }),
        state.phase === 'available' && state.notes.length ? jsx('ul', { className: 'dsh-fairy-hint', 'aria-label': '本次更新', children: state.notes.map((note, index) => jsx('li', { children: note }, index)) }) : null,
        ] }),
        jsxs('div', { className: 'dsh-fairy-actions', children: [
          jsx('button', { type: 'button', 'aria-label': '检查 Fairy 更新', disabled: state.busy || state.phase === 'unavailable', onClick: () => void updates.check(), children: state.phase === 'checking' ? '检查中…' : '检查更新' }),
          state.phase === 'available' ? jsx('button', { type: 'button', disabled: state.busy, onClick: () => void updates.install(), children: `更新到 ${state.version}` }) : null,
        ] }),
      ] });
    }

    function Settings({ controller, identitySettings, personaSettings, updates }) {
      const state = useController(controller);
      const [tab, setTab] = useSettingsMemory('tab', 'general');
      const [drafts, setDrafts] = React.useState({ persona: false, voice: false });
      const personaDirty = React.useCallback((dirty) => setDrafts((current) => current.persona === dirty ? current : { ...current, persona: dirty }), []);
      const voiceDirty = React.useCallback((dirty) => setDrafts((current) => current.voice === dirty ? current : { ...current, voice: dirty }), []);
      const tabs = [{ id: 'general', title: '通用配置' }, { id: 'persona', title: 'Fairy 人设' }, { id: 'voice', title: '语音服务' }];
      const hubId = React.useId();
      const panel = (id) => ({
        id: `${hubId}-${id}-panel`, role: 'tabpanel',
        'aria-labelledby': `${hubId}-${id}-tab`, hidden: tab !== id,
        className: 'dsh-fairy-settings-panel',
      });
      // Keep a cached value for the host settings bridge. Some host versions
      // return a fresh snapshot wrapper on every read; passing that directly to
      // useSyncExternalStore makes React treat every render as a change and can
      // abort the settings section render entirely. The visual Controller above
      // already follows the same stable-subscription pattern.
      const readIdentity = () => identitySettings.getSnapshot()?.value || {};
      const [identityValue, setIdentityValue] = React.useState(readIdentity);
      React.useEffect(() => {
        const refresh = () => setIdentityValue(readIdentity());
        refresh();
        return identitySettings.subscribe(refresh);
      }, [identitySettings]);
      const mode = identityValue.mode || 'ling';
      const visualStatus = React.useSyncExternalStore<SettingsSnapshot>(controller.settings.subscribe, controller.settings.getSnapshot, controller.settings.getSnapshot);
      const identityStatus = React.useSyncExternalStore<SettingsSnapshot>(identitySettings.subscribe, identitySettings.getSnapshot, identitySettings.getSnapshot);
      const [household, setHousehold] = useSettingsMemory('household', Array.isArray(identityValue.household) ? identityValue.household.join('、') : '');
      const householdEditing = React.useRef(false);
      React.useEffect(() => { if (!householdEditing.current) setHousehold(Array.isArray(identityValue.household) ? identityValue.household.join('、') : ''); }, [identityValue.household]);
      return jsxs('div', {
        className: 'dsh-fairy-hub dsh-fairy-settings',
        children: [
          jsx('div', { className: 'dsh-fairy-settings-tabs', role: 'tablist', 'aria-label': 'Fairy 设置菜单', children: tabs.map((item, index) => jsx('button', {
            type: 'button', role: 'tab', id: `${hubId}-${item.id}-tab`,
            'aria-controls': `${hubId}-${item.id}-panel`, 'aria-selected': tab === item.id,
            'data-dirty': drafts[item.id] || undefined,
            tabIndex: tab === item.id ? 0 : -1,
            onClick: () => setTab(item.id),
            onKeyDown: (event) => {
              let next = index;
              if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
              else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
              else if (event.key === 'Home') next = 0;
              else if (event.key === 'End') next = tabs.length - 1;
              else return;
              event.preventDefault();
              setTab(tabs[next].id);
              document.getElementById(`${hubId}-${tabs[next].id}-tab`)?.focus();
            },
            children: item.title,
          }, item.id)) }),
          visualStatus.error || identityStatus.error ? jsx('p', { role: 'alert', className: 'dsh-fairy-hint', children: `设置保存或读取失败：${visualStatus.error || identityStatus.error}。界面已恢复已提交值，可重新操作。` }) : null,
          jsx('div', { ...panel('general'), children: jsx(Card, {
            children: jsxs('div', {
              className: 'dsh-fairy-rows',
              children: [
                jsx(SwitchRow, {
                  title: 'HDD 外观',
                  hint: '显示网格、发光边框与 HDD 样式。',
                  checked: state.settings.enabled,
                  onChange: (event) => save(controller, 'enabled', event.target.checked),
                }),
                jsx('div', { className: 'dsh-fairy-row', children: jsx(Field, {
                  label: '配色方案',
                  hint: '自动保存，开启 HDD 后生效。',
                  children: jsx('select', {
                    value: state.settings.accent,
                    onChange: (event) => save(controller, 'accent', event.target.value),
                    children: [
                      jsx('option', { value: 'mist-silver', children: '雾银' }),
                      jsx('option', { value: 'soft-lilac', children: '淡紫' }),
                    ],
                  }),
                }) }),
                jsx(SwitchRow, {
                  title: '显示 Fairy',
                  hint: '隐藏时保留右下角控制条。',
                  checked: state.settings.mascotVisible,
                  onChange: (event) => save(controller, 'mascotVisible', event.target.checked),
                }),
                jsx(SwitchRow, {
                  title: '会话浮球',
                  hint: '会话开始后变为浮球，新对话保留原样。',
                  checked: state.settings.mascotFloating,
                  onChange: (event) => save(controller, 'mascotFloating', event.target.checked),
                }),
                jsx(SwitchRow, {
                  title: '低功耗模式',
                  hint: '减少动画，保留呼吸与状态气泡。',
                  checked: state.settings.powerMode === 'low-power',
                  onChange: (event) => save(controller, 'powerMode', event.target.checked ? 'low-power' : 'normal'),
                }),
                jsx(SwitchRow, {
                  title: '大肥鱼滑块',
                  hint: '替换模型菜单的推理滑块。',
                  checked: state.settings.chibiThumb === true,
                  onChange: (event) => save(controller, 'chibiThumb', event.target.checked),
                }),
                jsx(PluginUpdateRow, { updates }),
              ],
            }),
          }) }),
          jsxs('div', { ...panel('persona'), children: [jsx(Card, {
            children: jsxs('div', {
              className: 'dsh-fairy-rows dsh-fairy-rows--padded',
              children: [
                jsx(Field, {
                  label: 'Fairy 将我识别为',
                  hint: '自动保存，下一条消息生效。',
                  children: jsx('select', {
                    value: mode,
                    onChange: (event) => save(identitySettings, 'mode', event.target.value),
                    children: [
                      jsx('option', { value: 'ling', children: '铃' }),
                      jsx('option', { value: 'zhe', children: '哲' }),
                      jsx('option', { value: 'custom', children: '自定义' }),
                    ],
                  }),
                }),
                mode === 'custom'
                  ? jsx(Field, {
                      label: '自定义称呼',
                      children: jsx('input', { type: 'text', value: identityValue.customName || '', maxLength: 40, placeholder: '例如 铃', onChange: (event) => save(identitySettings, 'customName', event.target.value) }),
                    })
                  : null,
                identityStatus.error || identityStatus.status === 'saving' ? jsx('p', { className: 'dsh-fairy-hint', role: identityStatus.error ? 'alert' : 'status', children: identityStatus.error ? `身份保存失败：${identityStatus.error}` : '身份保存中…' }) : null,
                mode === 'custom'
                  ? jsx(Field, {
                      label: '第二助手（可选）',
                      children: jsx('input', { type: 'text', value: identityValue.secondAssistant || '', maxLength: 40, placeholder: '例如 哲', onChange: (event) => save(identitySettings, 'secondAssistant', event.target.value) }),
                    })
                  : null,
                mode === 'custom'
                  ? jsx(Field, {
                      label: '家庭成员（可选）',
                      hint: '逗号分隔，最多 12 人；离开时保存。',
                      children: jsx('input', { type: 'text', value: household, maxLength: 240, placeholder: '例如 安比、妮可', onChange: (event) => { householdEditing.current = true; setHousehold(event.target.value); }, onBlur: (event) => {
                        const values = event.target.value.split(/[、,，]/).map((value) => value.trim()).filter(Boolean).slice(0, 12);
                        void save(identitySettings, 'household', values).then(() => { householdEditing.current = false; setHousehold(values.join('、')); });
                      } }),
                    })
                  : null,
              ],
            }),
          }), jsx(PersonaSettings, { personaSettings, onDirty: personaDirty })] }),
          // 隐藏而不卸载，保留人设、连接草稿及进行中的请求。
          jsxs('div', { ...panel('voice'), children: [
            jsx(TtsSettings, { onDirty: voiceDirty }),
          ] }),
        ],
      });
    }

    const rawFetch = async (path, options) => {
      const origin = typeof location !== 'undefined' ? location.origin : '';
      const targets = [path, origin && origin !== 'null' ? `${origin}${path}` : null].filter(Boolean);
      let lastError = null;
      for (const target of targets) {
        try {
          return await fetch(target, { cache: 'no-store', ...options, headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) } });
        } catch (error) {
          if (options?.signal?.aborted) throw error;
          lastError = error;
        }
      }
      // A page served by an instance that has since restarted keeps its sockets
      // and its per-boot cookie, so every write dies at the transport layer with
      // a bare "Failed to fetch" — name the origin and say what to do about it.
      throw new Error(`无法连接插件宿主（页面可能来自重启前的实例）：请刷新页面后重试。origin=${origin} ${lastError?.message ? `[${lastError.message}]` : ''}`);
    };

    const jsonFetch = async (path, options?: any) => {
      const response = await rawFetch(path, options);
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 404) throw new Error('宿主未注册该路由（插件可能没装全，或实例需要重启）');
        throw new Error(body?.error?.message || body?.error || `HTTP ${response.status}`);
      }
      if (['/fairy-voice/config/update', '/fairy-voice/reference'].includes(path) || (path === '/fairy-voice/status' && body?.available === true)) {
        window.dispatchEvent(new CustomEvent('fairy-voice-refresh'));
      }
      return body;
    };

    /** PCM 采样率由响应指定；兼容服务返回完整 WAV 时按容器解码。 */
    const playAudio = async (buffer, contentType = '', owner, sampleRate = 32000) => {
      if (!owner.active || owner.controller.signal.aborted) return;
      if (!buffer.byteLength) throw new Error('语音服务返回了空音频，请重试。');
      const context = owner.context || new (window.AudioContext || window.webkitAudioContext)();
      owner.context = context;
      try {
      await context.resume();
      if (!owner.active || owner.controller.signal.aborted) return;
      if (context.state !== 'running') throw new Error('音频播放未能启动，请重新点击试听。');
      const head = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
      const isRiff = head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46;
      const type = String(contentType || '').toLowerCase();
      let audio;
      if (isRiff || type.includes('wav') || type.includes('mpeg') || type.includes('ogg')) {
        audio = await context.decodeAudioData(buffer.slice(0));
      } else {
        if (buffer.byteLength % 2 !== 0) throw new Error('PCM 字节数必须为偶数');
        const samples = new Int16Array(buffer);
        audio = context.createBuffer(1, samples.length, sampleRate);
        const channel = audio.getChannelData(0);
        for (let i = 0; i < samples.length; i += 1) channel[i] = samples[i] / 32768;
      }
      if (!owner.active || owner.controller.signal.aborted) return;
      const source = context.createBufferSource();
      owner.source = source;
      source.buffer = audio;
      source.connect(context.destination);
      // 音源提交不等于已播放；等真实结束事件后才允许界面显示成功。
      await new Promise<void>((resolve, reject) => {
        const finish = () => {
          owner.controller.signal.removeEventListener('abort', abort);
          source.onended = null;
          source.disconnect();
          resolve();
        };
        const abort = () => {
          try { source.stop(); } catch {}
          finish();
        };
        source.onended = finish;
        owner.controller.signal.addEventListener('abort', abort, { once: true });
        try { source.start(); }
        catch (error) {
          owner.controller.signal.removeEventListener('abort', abort);
          source.onended = null;
          source.disconnect();
          reject(error);
        }
      });
      } finally {
        await context.close().catch(() => {});
      }
    };

    function TtsSettings({ onDirty }) {
      const [config, setConfig] = React.useState(null);
      const savedConfig = React.useRef(config);
      savedConfig.current = config;
      const [state, setState] = React.useState('loading');
      const [configLoad, setConfigLoad] = React.useState('loading');
      const [loadAttempt, setLoadAttempt] = React.useState(0);
      const [previewPhase, setPreviewPhase] = React.useState('requesting');
      const [note, setNote] = React.useState('');
      const [validation, setValidation] = React.useState<Record<string, string>>({});
      const [referencePreview, setReferencePreview] = React.useState('');
      const [referenceName, setReferenceName] = React.useState('');
      const [referenceVersion, setReferenceVersion] = React.useState(0);
      React.useEffect(() => () => { if (referencePreview) URL.revokeObjectURL(referencePreview); }, [referencePreview]);
      const [draft, setDraft] = useSettingsMemory('voice', { protocol: 'gpt-sovits', ttsUrl: '', docsUrl: '', promptText: '', apiKey: '', model: '', voice: '', voiceMode: 'preset', responseFormat: 'wav', rawSampleRate: 32000 });
      const cloud = draft.protocol === 'openai';
      const connectionDrafts = React.useRef(settingsMemory.get('connections') || new Map());
      settingsMemory.set('connections', connectionDrafts.current);
      const selectProtocol = (protocol) => {
        cancelPreview();
        connectionDrafts.current.set(draft.protocol, draft);
        const cached = connectionDrafts.current.get(protocol);
        const remote = protocol === 'openai';
        setDraft(cached ? { ...cached, promptText: draft.promptText } : {
          ...draft, protocol, voiceMode: 'preset', apiKey: '', model: '', voice: '',
          ttsUrl: remote ? 'https://api.openai.com/v1/audio/speech' : 'http://127.0.0.1:9880/tts',
          docsUrl: remote ? 'https://api.openai.com/v1/models' : 'http://127.0.0.1:9880/docs',
        });
      };
      const [deployment, setDeployment] = React.useState<any>(null);
      const engineId = 'gpt-sovits';
      const [deployPending, setDeployPending] = React.useState(false);
      const [deployOperation, setDeployOperation] = React.useState('');
      const deployEpoch = React.useRef(0);
      const deployRequest = React.useRef(false);
      const [deployError, setDeployError] = React.useState('');
      const deploymentUi = deploymentView(deployment, deployOperation);
      const deploymentHint = {
        idle: '首次部署需下载模型，占用数 GB。',
        installed: '启动后自动连接本地服务。',
        ready: '上传参考音频与原文后即可试听。',
        stopped: '保留环境与模型，可再次启动。',
      }[deployment?.phase] || deployment?.message || '读取部署状态…';
      const busy = configLoad !== 'ready' || ['loading', 'saving', 'uploading', 'previewing', 'probing'].includes(state);
      const dirty = Boolean(config && (draft.apiKey.trim() || ['protocol', 'ttsUrl', 'docsUrl', 'promptText', 'model', 'voice', 'voiceMode', 'responseFormat', 'rawSampleRate'].some((field) => String(draft[field] ?? '') !== String(config[field] ?? ''))));
      React.useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
      React.useEffect(() => {
        setValidation({});
        setNote((current) => current.includes('请修正标记的设置项') ? '' : current);
      }, [draft]);
      const previewOwner = React.useRef<any>(null);
      const uploadController = React.useRef<AbortController>(null);
      const referenceInput = React.useRef<HTMLInputElement>(null);
      const referenceEditorId = React.useId();
      const cancelPreview = () => {
        const owner = previewOwner.current;
        if (!owner) return;
        owner.active = false;
        clearTimeout(owner.timeout);
        owner.controller.abort();
        try { owner.source?.stop(); } catch {}
        void owner.context?.close().catch(() => {});
        previewOwner.current = null;
      };
      React.useEffect(() => () => { cancelPreview(); uploadController.current?.abort(); }, []);
      const applyConfig = (value) => {
        if (!value) return;
        // 旧服务商配置映射到通用连接草稿，保存前不改写用户配置；已有音色 URI 可继续填写使用。
        const legacyCloud = value.protocol === 'siliconflow';
        setConfig(value);
        setDraft({
          protocol: legacyCloud ? 'openai' : value.protocol || 'gpt-sovits',
          ttsUrl: value.ttsUrl || '',
          docsUrl: value.docsUrl || '',
          promptText: value.promptText || '',
          apiKey: '',
          model: value.model || '', voice: legacyCloud && value.voiceMode === 'clone' ? value.cloudVoice || value.voice || '' : value.voice || '', voiceMode: 'preset',
          responseFormat: value.responseFormat || 'wav', rawSampleRate: legacyCloud ? 24000 : value.rawSampleRate || 32000,
        });
      };
      React.useEffect(() => {
        if (cloud) return;
        let cancelled = false;
        let timer;
        let lastPhase = '';
        let lastPort = null;
        const poll = async () => {
          const epoch = deployEpoch.current;
          try {
            const body = await jsonFetch('/fairy-voice/deployment');
            if (cancelled || deployRequest.current || epoch !== deployEpoch.current) return;
            const value = body.value?.engines?.find((item) => item.engine === engineId) || body.value;
            setDeployError('');
            if (value?.phase === 'ready' && (lastPhase !== 'ready' || value.port !== lastPort)) {
              const configBody = await jsonFetch('/fairy-voice/config');
              if (!cancelled && !deployRequest.current && epoch === deployEpoch.current && configBody?.value?.protocol === engineId) {
                const value = configBody.value;
                const previous = savedConfig.current;
                setConfig(value);
                setDraft((current) => (previous
                  ? current.apiKey.trim() || ['protocol', 'ttsUrl', 'docsUrl', 'promptText', 'model', 'voice', 'responseFormat', 'rawSampleRate'].some((field) => String(current[field] ?? '') !== String(previous[field] ?? ''))
                  : settingsMemory.has('voice'))
                  ? current : ({ ...current, protocol: value.protocol, rawSampleRate: value.rawSampleRate, ttsUrl: value.ttsUrl || '', docsUrl: value.docsUrl || '', apiKey: '' }));
              }
            }
            if (cancelled || deployRequest.current || epoch !== deployEpoch.current) return;
            setDeployment(value);
            if (value?.phase !== lastPhase && ['ready', 'stopped', 'error'].includes(value?.phase)) {
              window.dispatchEvent(new CustomEvent('fairy-voice-refresh'));
            }
            lastPhase = value?.phase;
            lastPort = value?.port;
          } catch (error) {
            if (!cancelled && !deployRequest.current && epoch === deployEpoch.current) setDeployError(`读取部署状态失败：${error.message || error}`);
          } finally {
            if (!cancelled) timer = setTimeout(poll, 2000);
          }
        };
        void poll();
        return () => { cancelled = true; clearTimeout(timer); };
      }, [engineId, cloud]);
      const deployAction = async (action) => {
        if (deployRequest.current || busy) return;
        deployRequest.current = true;
        deployEpoch.current++;
        setDeployPending(true);
        setDeployOperation(action);
        setDeployError('');
        try {
          cancelPreview();
          const body = await jsonFetch('/fairy-voice/deployment', { method: 'POST', body: JSON.stringify({ action, engine: engineId }) });
          setDeployment(body.value);
          if (['ready', 'stopped'].includes(body.value?.phase)) window.dispatchEvent(new CustomEvent('fairy-voice-refresh'));
        } catch (error) {
          setDeployError(`操作失败：${error.message || error}`);
        } finally { deployRequest.current = false; deployEpoch.current++; setDeployPending(false); setDeployOperation(''); }
      };
      React.useEffect(() => {
        let cancelled = false;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15_000);
        setConfigLoad('loading');
        jsonFetch('/fairy-voice/config', { signal: controller.signal })
          .then((body) => { if (!body?.value) throw new Error('配置响应无效'); if (!cancelled) { if (settingsMemory.has('voice')) setConfig(body.value); else applyConfig(body.value); setConfigLoad('ready'); setState('ready'); setNote(''); } })
          .catch((error) => {
            if (cancelled) return;
            const message = String(error?.message || error);
            setConfigLoad('error');
            setState('error');
            setNote(`读取当前配置失败：${message}`);
          }).finally(() => clearTimeout(timeout));
        return () => { cancelled = true; clearTimeout(timeout); controller.abort(); };
      }, [loadAttempt]);
      const draftPayload = (requireConnection = true) => {
        const errors: Record<string, string> = {};
        for (const field of ['ttsUrl', 'docsUrl']) {
          try { if (!['http:', 'https:'].includes(new URL(draft[field]).protocol)) throw new Error(); }
          catch { errors[field] = '请输入完整的 HTTP 或 HTTPS 地址'; }
        }
        if (requireConnection && cloud && !draft.model.trim()) errors.model = '请填写模型 ID';
        if (requireConnection && cloud && draft.voiceMode === 'preset' && !draft.voice.trim()) errors.voice = '请填写音色 ID';
        if (draft.responseFormat === 'pcm' && (!Number.isInteger(draft.rawSampleRate) || draft.rawSampleRate < 8000 || draft.rawSampleRate > 192000)) errors.rawSampleRate = '采样率须为 8000–192000 的整数';
        setValidation(errors);
        if (Object.keys(errors).length) {
          requestAnimationFrame(() => {
            const field = document.querySelector<HTMLElement>('.dsh-fairy-settings-panel:not([hidden]) [aria-invalid="true"]');
            for (let parent = field?.parentElement; parent; parent = parent.parentElement) if (parent instanceof HTMLDetailsElement) parent.open = true;
            field?.focus(); field?.scrollIntoView({ block: 'center' });
          });
          throw new Error('请修正标记的设置项');
        }
        const payload: any = { ...draft };
        if (!draft.apiKey.trim()) delete payload.apiKey;
        return payload;
      };
      const persistDraft = async (requireConnection = true) => {
        const body = await jsonFetch('/fairy-voice/config/update', { method: 'POST', body: JSON.stringify(draftPayload(requireConnection)) });
        // 保存期间仍可继续编辑；迟到的成功响应不能抹掉更新的草稿。
        if (settingsMemory.get('voice') === draft) applyConfig(body?.value);
        else if (body?.value) setConfig(body.value);
        return body;
      };
      const save = async () => {
        setState('saving');
        try {
          /* An empty key field means "leave the stored key alone"; the host
           * treats a missing apiKey the same way, so only send a real value. */
          await persistDraft();
          setState('ready');
          setNote('已保存');
        } catch (error) {
          setState('error');
          setNote(`保存失败：${error.message || error}`);
        }
      };
      const clearKey = async () => {
        if (busy || deployPending || deployment?.busy) return;
        setState('saving');
        try {
          const body = await jsonFetch('/fairy-voice/config/update', { method: 'POST', body: JSON.stringify({ clearApiKey: true }) });
          if (body?.value) setConfig(body.value);
          // 清除的是已提交密钥，用户输入的新草稿不属于这次请求。
          setState('ready');
          setNote('已清除已保存密钥；输入框中的草稿仍保留。');
        } catch (error) {
          setState('error');
          setNote(`清除失败：${error.message || error}`);
        }
      };
      const probe = async () => {
        setState('probing');
        try {
          const body = await jsonFetch('/fairy-voice/status', { method: 'POST', body: JSON.stringify({ config: draftPayload() }) });
          const available = body?.available === true;
          setState(available ? 'ready' : 'error');
          setNote(available ? body.note || '连接正常' : `未连接：${body?.reason || '服务未响应'}`);
        } catch (error) {
          setState('error');
          setNote(`探活失败：${error.message || error}`);
        }
      };
      const preview = async () => {
        cancelPreview();
        const owner: any = { active: true, controller: new AbortController() };
        previewOwner.current = owner;
        const timeout = owner.timeout = setTimeout(() => {
          owner.controller.abort();
          void owner.context?.close().catch(() => {});
        }, 180_000);
        setState('previewing');
        setPreviewPhase('requesting');
        setNote('正在请求合成试听…');
        try {
          // 在点击手势内创建并解锁，避免网络等待后丢失浏览器的播放授权。
          owner.context = new (window.AudioContext || window.webkitAudioContext)();
          await owner.context.resume();
          if (!owner.active) return;
          if (owner.controller.signal.aborted) throw new Error('试听超时，请重试。');
          const payload = draftPayload();
          if (!cloud && config?.referencePresent === false) {
            throw new Error('参考音频未上传或已丢失，请先上传参考音频，并填写准确原文。');
          }
          const text = draft.promptText.trim();
          if (!text) throw new Error(cloud ? '请填写试听文本。' : '请填写参考音频的准确原文。');
          const response = await rawFetch('/fairy-voice/tts', {
            method: 'POST',
            body: JSON.stringify({ text, config: payload }),
            signal: owner.controller.signal,
          });
          if (!response.ok) { const body = await response.json().catch(() => null); throw new Error(body?.error?.message || `HTTP ${response.status}`); }
          setPreviewPhase('receiving');
          setNote('正在接收音频，完整接收后播放…');
          const buffer = await response.arrayBuffer();
          if (!owner.active) return;
          if (owner.controller.signal.aborted) throw new Error('试听超时，请重试。');
          const rate = Number(response.headers.get('x-fairy-sample-rate') || response.headers.get('x-audio-sample-rate')) || 32000;
          setNote('正在播放试听…');
          setPreviewPhase('playing');
          await playAudio(buffer, response.headers.get('content-type') || '', owner, rate);
          if (!owner.active) return;
          if (owner.controller.signal.aborted) throw new Error('试听超时，请重试。');
          setState('ready');
          setNote('已播放试听');
        } catch (error) {
          if (!owner.active) return;
          cancelPreview();
          setState('error');
          setNote(`试听失败：${error.message || error}`);
        } finally { clearTimeout(timeout); }
      };
      const upload = async (event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        const controller = new AbortController();
        uploadController.current = controller;
        setState('uploading');
        try {
          if (file.size > 24 * 1024 * 1024) throw new Error('参考音频不能超过 24 MB');
          setReferencePreview(URL.createObjectURL(file));
          setReferenceName(file.name);
          // 云端上传只保存素材，不要求先填完合成连接。
          const base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(reader.error || new Error('read failed'));
            reader.readAsDataURL(file);
          });
          if (controller.signal.aborted) throw new Error('上传已取消');
          const body = await jsonFetch('/fairy-voice/reference', { method: 'POST', body: JSON.stringify({ audioBase64: base64, filename: file.name, promptText: draft.promptText }), signal: controller.signal });
          if (body?.value) setConfig(body.value);
          setReferencePreview('');
          setReferenceName('');
          setReferenceVersion((value) => value + 1);
          setState('ready');
          setNote(`已上传 ${file.name}`);
        } catch (error) {
          const body = await jsonFetch('/fairy-voice/config').catch(() => null);
          if (body?.value) setConfig(body.value);
          setState('error');
          setNote(controller.signal.aborted ? '上传已取消，请重新上传' : `上传失败：${error.message || error}`);
        } finally { uploadController.current = null; event.target.value = ''; }
      };
      if (state === 'missing') {
        return jsx(Card, { title: '语音服务（TTS）', wide: true, children: jsx('div', { className: 'dsh-fairy-rows dsh-fairy-rows--padded', children: jsx('p', { className: 'dsh-fairy-hint', children: '未安装 dsh-fairy-speech，语音服务不可配置。' }) }) });
      }
      const connectionFields = [
          jsx(Field, { label: '合成端点', error: validation.ttsUrl, children: jsx('input', { type: 'url', value: draft.ttsUrl, placeholder: 'http://127.0.0.1:9880/tts', onChange: (event) => setDraft({ ...draft, ttsUrl: event.target.value }) }) }),
          jsx(Field, { label: '探活端点', error: validation.docsUrl, children: jsx('input', { type: 'url', value: draft.docsUrl, placeholder: 'http://127.0.0.1:9880/docs', onChange: (event) => setDraft({ ...draft, docsUrl: event.target.value }) }) }),
          cloud ? jsx(Field, { label: 'API Key（可选）', children: jsx('input', { type: 'password', value: draft.apiKey, autoComplete: 'off', placeholder: config?.apiKeySet ? `已设置 ${config.apiKeyMask || ''}（留空保持不变）` : '填写服务商提供的 API Key', onChange: (event) => setDraft({ ...draft, apiKey: event.target.value }) }) }) : null,
          cloud && config?.apiKeySet ? jsxs('div', { className: 'dsh-fairy-hint', children: [
            `API Key 已设置${config.apiKeySource === 'env' ? '（环境变量）' : ''}`,
            jsx('button', { type: 'button', onClick: clearKey, disabled: busy || deployPending || deployment?.busy, children: '清除已保存密钥' }),
          ] }) : null,
      ];
      const connectionSettings = cloud ? jsx(React.Fragment, { children: connectionFields }) : jsx(Details, {
        key: 'local-connection',
        title: '高级设置',
        hint: '自定义服务地址',
        children: connectionFields,
      });
      return jsx(Card, {
        wide: true,
        children: [
          configLoad !== 'ready' ? jsxs('div', { className: 'dsh-fairy-hint', role: configLoad === 'error' ? 'alert' : 'status', children: [
            configLoad === 'loading' ? '正在读取语音配置…' : note,
            configLoad === 'error' ? jsx('button', { type: 'button', onClick: () => setLoadAttempt((value) => value + 1), children: '重试读取配置' }) : null,
          ] }) : null,
          jsxs('div', {
            className: 'dsh-fairy-rows dsh-fairy-rows--padded',
            children: [
              jsx('div', { className: 'dsh-fairy-service-tabs', role: 'group', 'aria-label': '服务位置', children: [
                jsx('button', { type: 'button', 'aria-pressed': !cloud, disabled: busy, onClick: () => { if (cloud) selectProtocol(engineId); }, children: '本地部署' }),
                jsx('button', { type: 'button', 'aria-pressed': cloud, disabled: busy || deployPending || deployment?.busy, onClick: () => { if (!cloud) selectProtocol('openai'); }, children: '云端 API' }),
              ] }),
              cloud ? jsx('p', { className: 'dsh-fairy-hint', children: 'OpenAI 兼容 TTS' }) : null,
              cloud ? connectionSettings : null,
              !cloud ? jsxs(React.Fragment, { children: [
              jsxs('div', { className: 'dsh-fairy-deployment-status', children: [
              jsxs('div', { className: 'dsh-fairy-deployment-copy', children: [
                jsxs('div', { className: 'dsh-fairy-deployment-heading', children: [
                  jsx('span', { children: 'GPT-SoVITS' }),
                  jsx('span', { className: 'dsh-fairy-deployment-tag', 'data-state': deploymentUi.running ? 'running' : deployment?.phase === 'error' ? 'error' : 'idle', role: 'status', 'aria-live': 'polite', children: deploymentUi.tag }),
                ] }),
                jsx('p', { className: 'dsh-fairy-hint', role: deployError || deployment?.phase === 'error' ? 'alert' : undefined, children: deployError || (deployment?.supported === false ? '此设备请连接已部署的服务。' : deploymentHint) }),
              ] }),
              jsxs('div', { className: 'dsh-fairy-actions', children: [
                jsx('button', {
                  type: 'button',
                  className: deploymentUi.running ? 'dsh-fairy-deployment-main' : 'dsh-fairy-deployment-main dsh-fairy-primary-action',
                  onClick: () => deployAction(deploymentUi.action),
                  disabled: busy || deploymentUi.disabled,
                  children: deploymentUi.label,
                }),
                deploymentUi.cancel ? jsx('button', { type: 'button', onClick: () => deployAction('stop'), disabled: busy || deployPending, children: '取消部署' }) : null,
              ] }),
              deploymentUi.progress ? jsx('progress', { className: 'dsh-fairy-deployment-progress', 'aria-label': '部署进行中' }) : null,
              ] }),
              deployment?.log ? jsx(Details, { title: '部署日志', hint: '', children: jsx('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '180px', overflow: 'auto', fontSize: '12px' }, children: deployment.log }) }) : null,
              ] }) : jsxs(React.Fragment, { children: [
                jsx(Field, { label: '模型', error: validation.model, children: jsx('input', { value: draft.model, placeholder: '填写服务商当前支持的模型 ID', onChange: (event) => setDraft({ ...draft, model: event.target.value }) }) }),
                jsx(Field, { label: '音色 ID', error: validation.voice, children: jsx('input', { value: draft.voice, placeholder: '服务商提供的音色名称或 URI', onChange: (event) => setDraft({ ...draft, voice: event.target.value }) }) }),
              ] }),
            ],
          }),
          jsxs('div', {
            className: 'dsh-fairy-rows dsh-fairy-rows--padded',
            children: [
              jsxs('div', { className: 'dsh-fairy-speech-engine', children: [
                jsx('h3', { className: 'dsh-fairy-card-title', children: cloud ? '试听' : '音色与声音复刻' }),
                jsx('label', { htmlFor: referenceEditorId, className: 'dsh-fairy-field-label', children: cloud ? '试听文本' : '参考音频提示文本' }),
                jsxs('div', { className: 'dsh-fairy-reference-input-shell', children: [
                  jsx('textarea', { id: referenceEditorId, 'aria-label': cloud ? '试听文本' : '参考音频提示文本', value: draft.promptText, rows: 2, placeholder: cloud ? '填写希望所选音色朗读的文字' : '参考音频里说的那句话', onChange: (event) => setDraft({ ...draft, promptText: event.target.value }) }),
                  jsxs('div', { className: 'dsh-fairy-reference-controls', children: [
                    jsx('button', { type: 'button', className: 'dsh-fairy-reference-upload', disabled: busy, onClick: () => referenceInput.current?.click(), children: state === 'uploading' ? '上传中…' : '上传参考音频' }),
                    jsx('input', { ref: referenceInput, hidden: true, type: 'file', 'aria-label': '参考音频文件', accept: '.wav,.mp3,.flac,.ogg,.m4a', disabled: busy, onChange: upload }),
                    jsx('span', { className: 'dsh-fairy-hint', children: config ? config.referencePresent ? `${config.referenceAudio || 'fairy_ref.wav'}（${Math.round((config.referenceBytes || 0) / 1024)} KB）` : cloud ? '参考音频可选' : '未上传参考音频' : '读取中…' }),
                  ] }),
                ] }),
                config?.referencePresent ? jsx(Field, { label: '已保存参考音频', children: jsx('audio', { controls: true, preload: 'metadata', src: `/fairy-voice/reference?v=${referenceVersion}` }) }) : null,
                referencePreview ? jsx(Field, { label: `本地待上传预览：${referenceName}（未保存）`, children: jsx('audio', { controls: true, preload: 'metadata', src: referencePreview }) }) : null,
                cloud ? jsx('p', { className: 'dsh-fairy-hint', children: '按所选音色试听；上传音频不改变音色。' }) : null,
              ] }),
              cloud ? jsx(React.Fragment, { children: [
                jsx(Field, { label: '输出格式', children: jsxs('select', { value: draft.responseFormat, onChange: (event) => setDraft({ ...draft, responseFormat: event.target.value }), children: [
                  jsx('option', { value: 'wav', children: 'WAV（推荐）' }), jsx('option', { value: 'pcm', children: 'PCM' }),
                ] }) }),
                draft.responseFormat === 'pcm' ? jsx(Field, { label: 'PCM 采样率', error: validation.rawSampleRate, children: jsx('input', { type: 'number', value: draft.protocol === 'openai' ? 24000 : draft.rawSampleRate, disabled: draft.protocol === 'openai', onChange: (event) => setDraft({ ...draft, rawSampleRate: Number(event.target.value) }) }) }) : null,
              ] }) : null,
              !cloud ? connectionSettings : null,
              jsxs('div', { className: 'dsh-fairy-actions', children: [
                jsx('button', { type: 'button', className: 'dsh-fairy-secondary-action', onClick: probe, disabled: busy || deployPending || (!cloud && deployment?.busy), children: state === 'probing' ? '检测中…' : cloud ? '测试连接' : '检测服务' }),
                jsx('button', { type: 'button', className: 'dsh-fairy-secondary-action', onClick: preview, disabled: busy || deployPending || (!cloud && deployment?.busy), children: state === 'previewing' ? previewPhase === 'playing' ? '播放中…' : previewPhase === 'receiving' ? '接收音频…' : '请求中…' : '试听' }),
                state === 'uploading' ? jsx('button', { type: 'button', onClick: () => uploadController.current?.abort(), children: '取消上传' }) : null,
                state === 'previewing' ? jsx('button', { type: 'button', onClick: () => { cancelPreview(); setState('ready'); setNote('试听已取消'); }, children: previewPhase === 'playing' ? '停止试听' : '取消试听' }) : null,
              ] }),
            ],
          }),
          jsx(SettingsFooter, {
            status: (note && !(dirty && note === '已保存') ? note : dirty ? '有未保存的更改' : '与已保存配置一致'),
            hint: '保存后，后续朗读生效。',
            error: state === 'error',
            disabled: !dirty || busy || deployPending || (!cloud && deployment?.busy),
            saving: state === 'saving',
            onSave: save,
          }),
        ],
      });
    }

    function PersonaSettings({ personaSettings, onDirty }) {
      const snapshot = React.useSyncExternalStore<any>(personaSettings.subscribe, personaSettings.getSnapshot, personaSettings.getSnapshot);
      const stored = React.useMemo(() => snapshot?.value || {}, [snapshot]);
      const [text, setText] = useSettingsMemory<string | null>('persona-text', null);
      const [enabled, setEnabled] = useSettingsMemory('persona-enabled', stored.enabled !== false);
      const [corpus, setCorpus] = React.useState<Array<{ id: string; bytes: number }>>([]);
      const [corpusDraft, setCorpusDraft] = useSettingsMemory<string[] | null>('persona-corpus', null);
      const [corpusOpen, setCorpusOpen] = React.useState(false);
      const [corpusState, setCorpusState] = React.useState<'loading' | 'ready' | 'error'>('loading');
      const [previewId, setPreviewId] = React.useState<string | null>(null);
      const [corpusBodies, setCorpusBodies] = React.useState<Record<string, string>>({});
      const [note, setNote] = React.useState('');
      const [info, setInfo] = React.useState(null);
      const [busy, setBusy] = React.useState(false);
      const [failed, setFailed] = React.useState(false);
      const [defaultFailed, setDefaultFailed] = React.useState(false);
      const [undo, setUndo] = useSettingsMemory<{ text: string; corpus: string[] } | null>('persona-undo', null);
      const editing = React.useRef(settingsMemory.get('persona-editing') === true);
      const addButton = React.useRef<HTMLButtonElement>(null);
      const picker = React.useRef<HTMLDivElement>(null);
      const operation = React.useRef<AbortController | null>(null);
      const editorId = React.useId();
      const defaultReady = typeof info?.defaultText === 'string';
      const defaultText = defaultReady ? info.defaultText.replace(/\r\n?/g, '\n') : '';
      const storedText = typeof stored.text === 'string' ? stored.text : '';
      const savedText = storedText.trim() ? storedText : defaultText;
      const currentText = text ?? savedText;
      const storedCorpus = React.useMemo<string[]>(() => Array.isArray(stored.corpus) ? [...new Set<string>(stored.corpus.filter((id) => typeof id === 'string'))] : [], [stored.corpus]);
      const attached = corpusDraft ?? storedCorpus;
      const differs = defaultReady && (currentText !== defaultText || attached.length > 0);
      const dirty = (text !== null && text !== savedText) || JSON.stringify(attached) !== JSON.stringify(storedCorpus) || enabled !== (stored.enabled !== false);
      const corpusTitle = (id: string) => ({
        'agent.cordis.yml': '人格与关系',
        'behavior/fairy_behavior_rules.json': '行为规范',
        'style/fairy_speech_style.json': '表达风格',
        'style/fairy_voice_model.json': '语气样本',
        'personality/fairy_world_view.json': '世界观',
      }[id] || id.split('/').pop());
      const remember = () => setUndo({ text: currentText, corpus: [...attached] });
      const loadCorpus = () => {
        setCorpusState('loading');
        return jsonFetch('/dsh-fairy/persona/corpus')
          .then((body) => {
            if (!Array.isArray(body?.value)) throw new Error('语料清单格式错误');
            setCorpus(body.value.filter((entry) => typeof entry?.id === 'string'));
            setCorpusState('ready');
          })
          .catch(() => setCorpusState('error'));
      };
      const loadDefault = () => {
        setDefaultFailed(false);
        return jsonFetch('/dsh-fairy/persona')
          .then((body) => { setInfo(body?.value || null); setDefaultFailed(typeof body?.value?.defaultText !== 'string'); })
          .catch(() => setDefaultFailed(true));
      };
      React.useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
      React.useEffect(() => { settingsMemory.set('persona-editing', dirty || editing.current); }, [text, enabled, corpusDraft, dirty]);
      React.useEffect(() => {
        // 未保存草稿不跟随句柄的乐观快照变化，避免保存失败时丢失编辑。
        if (!editing.current) {
          setText(null);
          setCorpusDraft(null);
          setEnabled(stored.enabled !== false);
        }
      }, [stored.text, stored.enabled, stored.corpus]);
      React.useEffect(() => {
        if (corpusOpen) picker.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
      }, [corpusOpen]);
      React.useEffect(() => {
        let cancelled = false;
        jsonFetch('/dsh-fairy/persona')
          .then((body) => { if (!cancelled) { setInfo(body?.value || null); setDefaultFailed(typeof body?.value?.defaultText !== 'string'); } })
          .catch(() => { if (!cancelled) setDefaultFailed(true); });
        jsonFetch('/dsh-fairy/persona/corpus')
          .then((body) => {
            if (cancelled) return;
            if (!Array.isArray(body?.value)) throw new Error('语料清单格式错误');
            setCorpus(body.value.filter((entry) => typeof entry?.id === 'string'));
            setCorpusState('ready');
          })
          .catch(() => { if (!cancelled) setCorpusState('error'); });
        return () => { cancelled = true; operation.current?.abort(); };
      }, []);
      const persist = async () => {
        if (busy) return;
        setBusy(true);
        setFailed(false);
        try {
          // 正文与语料分别保存，移除语料不会误删用户编辑过的正文。
          const value = !currentText.trim() || (defaultReady && currentText === defaultText) ? '' : currentText;
          const saved = await personaSettings.setMany({ text: value, enabled, corpus: attached });
          editing.current = false;
          settingsMemory.set('persona-editing', false);
          setText(null);
          setCorpusDraft(null);
          setUndo(null);
          setEnabled(saved.enabled !== false);
          setNote(!currentText.trim() ? '已保存，使用默认人设' : '已保存');
          const body = await jsonFetch('/dsh-fairy/persona').catch(() => null);
          if (body?.value) setInfo(body.value);
        } catch (error) {
          setFailed(true);
          setNote(`保存失败：${error.message || error}`);
        } finally { setBusy(false); }
      };
      const readCorpusBody = async (id: string) => {
        if (typeof corpusBodies[id] === 'string') return corpusBodies[id];
        const controller = new AbortController();
        operation.current = controller;
        const body = await jsonFetch(`/dsh-fairy/persona/corpus/file?id=${encodeURIComponent(id)}`, { signal: controller.signal });
        if (typeof body?.value?.text !== 'string' || !body.value.text.trim()) throw new Error('语料为空');
        setCorpusBodies((previous) => ({ ...previous, [id]: body.value.text }));
        return body.value.text;
      };
      const insert = async (id: string) => {
        if (busy) return;
        if (attached.includes(id) || !corpus.some((entry) => entry.id === id)) return;
        setBusy(true);
        setFailed(false);
        try {
          await readCorpusBody(id);
          editing.current = true;
          remember();
          setCorpusDraft([...attached, id]);
          setCorpusOpen(false);
          setPreviewId(null);
          setNote(`已添加“${corpusTitle(id)}”，尚未保存`);
          requestAnimationFrame(() => addButton.current?.focus());
        } catch (error) {
          if (error.name !== 'AbortError') { setFailed(true); setNote(`语料读取失败：${id}；${error.message || error}，请重试`); }
        } finally { setBusy(false); }
      };
      const preview = async (id: string) => {
        if (busy) return;
        setCorpusOpen(false);
        if (previewId === id) { setPreviewId(null); return; }
        setBusy(true);
        setFailed(false);
        try {
          await readCorpusBody(id);
          setPreviewId(id);
        } catch (error) {
          if (error.name !== 'AbortError') { setFailed(true); setNote(`语料读取失败：${id}；${error.message || error}，请重试`); }
        } finally { setBusy(false); }
      };
      const glyph = (kind: 'plus' | 'chevron' | 'close' | 'check') => jsx('svg', { viewBox: '0 0 24 24', 'aria-hidden': true, children: jsx('path', { d: { plus: 'M12 5v14M5 12h14', chevron: 'm6 9 6 6 6-6', close: 'm18 6-12 12M6 6l12 12', check: 'm20 6-11 11-5-5' }[kind] }) });
      return jsx(Card, {
        wide: true,
        children: jsxs('div', {
          className: 'dsh-fairy-rows dsh-fairy-persona-editor',
          children: [
            jsx(SwitchRow, {
              title: '使用 Fairy 人设',
              hint: '关闭不注入人设，保留正文。',
              checked: enabled,
              onChange: (event) => { editing.current = true; setEnabled(event.target.checked); setNote(''); setFailed(false); },
              disabled: busy,
            }),
            jsxs('div', {
              hidden: !enabled,
              className: 'dsh-fairy-rows dsh-fairy-rows--padded',
              children: [
        jsxs('div', { className: 'dsh-fairy-persona-input-shell', onKeyDown: (event) => { if (event.key === 'Escape' && corpusOpen) { event.stopPropagation(); setCorpusOpen(false); addButton.current?.focus(); } }, children: [
        jsx('div', { className: 'dsh-fairy-persona-heading', hidden: !differs, children:
          jsx('div', { className: 'dsh-fairy-actions', children:
            jsx('button', { type: 'button', className: 'dsh-fairy-persona-quiet', hidden: !differs, disabled: busy || !defaultReady, onClick: () => { editing.current = true; remember(); setText(defaultText); setCorpusDraft([]); setPreviewId(null); setCorpusOpen(false); setFailed(false); setNote('已恢复默认人设，尚未保存'); }, children: '恢复默认' }),
          }),
        }),
        jsx('textarea', {
          id: editorId,
          'aria-label': '人设内容',
          'data-dsh-fairy-setting': '人设内容',
          'aria-describedby': `${editorId}-hint`,
          value: currentText,
          rows: 12,
          disabled: busy || !enabled || (!defaultReady && !storedText.trim()),
          spellCheck: false,
          placeholder: '',
          onFocus: () => { setCorpusOpen(false); setPreviewId(null); },
          onChange: (event) => { editing.current = true; setText(event.target.value); setNote(''); setFailed(false); },
          style: { fontFamily: 'inherit', lineHeight: 1.5, resize: 'vertical' },
        }),
        jsxs('div', { className: 'dsh-fairy-corpus-controls', children: [
          jsxs('button', { ref: addButton, type: 'button', 'data-dsh-fairy-setting': '参考语料', className: 'dsh-fairy-corpus-add', 'aria-expanded': corpusOpen, 'aria-controls': `${editorId}-corpus`, disabled: busy || (!defaultReady && !storedText.trim()), onClick: () => { setCorpusOpen(!corpusOpen); setPreviewId(null); }, children: [glyph('plus'), jsx('span', { children: '添加语料' }), glyph('chevron')] }),
          jsx('div', { className: 'dsh-fairy-corpus-chips', hidden: !attached.length, children: attached.map((id) => jsxs('div', { className: 'dsh-fairy-corpus-chip', children: [
            jsx('button', { type: 'button', disabled: busy, title: id, 'aria-expanded': previewId === id, onClick: () => void preview(id), children: corpusTitle(id) }),
            jsx('button', { type: 'button', className: 'dsh-fairy-corpus-remove', disabled: busy, 'aria-label': `移除${corpusTitle(id)}`, onClick: () => { editing.current = true; remember(); setCorpusDraft(attached.filter((value) => value !== id)); setPreviewId(null); setFailed(false); setNote('已移除语料，可撤销；保存后生效'); requestAnimationFrame(() => addButton.current?.focus()); }, children: glyph('close') }),
          ] }, id)) }),
        ] }),
        jsx('div', { id: `${editorId}-corpus`, ref: picker, className: 'dsh-fairy-corpus-picker', hidden: !corpusOpen, 'aria-label': '可选参考语料', children:
          corpusState === 'loading' ? jsx('span', { className: 'dsh-fairy-hint', role: 'status', children: '正在加载语料…' }) :
          corpusState === 'error' ? jsxs('div', { className: 'dsh-fairy-hint', role: 'alert', children: ['语料列表加载失败。', jsx('button', { type: 'button', disabled: busy, onClick: () => void loadCorpus(), children: '重试' })] }) :
          corpus.length ? corpus.map((entry) => jsxs('button', { type: 'button', className: 'dsh-fairy-corpus-option', title: `${entry.id}（${Math.round(entry.bytes / 1024)} KB）`, 'aria-label': `${corpusTitle(entry.id)}${attached.includes(entry.id) ? '，已添加' : '，点击添加'}`, disabled: busy || attached.includes(entry.id), onClick: () => void insert(entry.id), children: [jsx('span', { children: corpusTitle(entry.id) }), attached.includes(entry.id) ? glyph('check') : null] }, entry.id)) :
          jsx('span', { className: 'dsh-fairy-hint', children: '没有可添加的参考语料。' }),
        }),
        previewId ? jsxs('div', { className: 'dsh-fairy-corpus-preview', children: [jsx('strong', { children: corpusTitle(previewId) }), jsx('pre', { children: corpusBodies[previewId] })] }) : null,
        ] }),
        jsx('p', { id: `${editorId}-hint`, className: 'dsh-fairy-hint', hidden: !!currentText.trim() || (!defaultReady && !storedText.trim()), children: '正文留空，保存后使用默认人设。' }),
        jsxs('div', { className: 'dsh-fairy-persona-footer', children: [
          jsx('span', { className: 'dsh-fairy-hint', children: defaultReady || storedText.trim() ? `${currentText.length} 字${attached.length ? ` · 附加 ${attached.length} 份语料` : ''}` : '正在加载默认人设…' }),
          jsxs('div', { className: 'dsh-fairy-actions', children: [
            jsx('button', { type: 'button', hidden: undo === null, disabled: busy, onClick: () => { editing.current = true; setText(undo.text); setCorpusDraft(undo.corpus); setUndo(null); setPreviewId(null); setFailed(false); setNote('已撤销上次操作，尚未保存'); }, children: '撤销上次操作' }),
          ] }),
        ] }),
              ],
            }),
        defaultFailed ? jsxs('div', { className: 'dsh-fairy-hint', role: 'alert', children: ['默认人设加载失败。', jsx('button', { type: 'button', onClick: () => void loadDefault(), children: '重试' })] }) : null,
        jsx(SettingsFooter, {
          status: note || (dirty ? '有未保存的更改' : defaultFailed || snapshot?.error ? '人设读取失败，请重试' : !defaultReady || snapshot?.status === 'loading' ? '正在读取人设…' : '与已保存配置一致'),
          hint: '保存后，下一条消息生效。',
          error: failed,
          disabled: busy || !dirty,
          saving: busy,
          onSave: () => void persist(),
        }),
          ],
        }),
      });
    }

function apply(ctx: FairyClientContext) {
      return diagnostics.guard('apply', () => {
      const updates = createPluginUpdates();
      ctx.effect(() => () => updates.dispose(), 'dsh-fairy-visual plugin updates');
      ctx.inject(['remote', 'remote.pluginManager'], (scope) => {
        void updates.attach(scope.get('remote.pluginManager'), scope.get('remote')).catch((error) => diagnostics.warn('update.attach', {}, error));
        scope.effect(() => () => updates.detach());
      });
      ctx.effect(() => () => modeProjection.dispose(), 'dsh-fairy-visual document projection');
      const settings = createSettingsHandle(SETTINGS_NAMESPACE);
      registerReasoningMenu(ctx, settings);
      const identitySettings = createSettingsHandle(IDENTITY_SETTINGS_NAMESPACE);
      const personaSettings = createSettingsHandle(PERSONA_SETTINGS_NAMESPACE);
      ctx.effect(() => () => {
        settings.dispose();
        identitySettings.dispose();
        personaSettings.dispose();
      }, 'dsh-fairy-visual settings lifecycle');
      injectStyles();
      const removeThemeFallbacks = injectThemeFallbacks();
      ctx.effect(() => removeThemeFallbacks, 'dsh-fairy-visual theme fallbacks');
      const selectionGuard = createSelectionGuard({
        selector: [
          OFFICIAL_SELECTORS.sidebarResizeHandle,
          '.dsh-fairy-composer-resizer',
          '.dsh-history-overlay-scrollbar-thumb',
        ].join(','),
      });
      ctx.effect(() => () => selectionGuard.dispose(), 'dsh-fairy-visual selection guard');
      const controller = new Controller(settings, createSessionSource(ctx), { visualTransitions, mascotRuntime, modeProjection, hostTheme: ctx.theme });
      ctx.on('theme/change', () => controller.syncHostTheme());
      try {
        // Same opt-in flag as entry.js: lets the CDP probes read the projected
        // activity/lifecycle for the bound Session instead of guessing from pixels.
        if (globalThis.localStorage?.getItem('dsh-fairy:debug') === '1') {
          globalThis.__dshFairyController = controller;
          globalThis.__dshFairyUpdates = updates;
          ctx.effect(() => () => {
            if (globalThis.__dshFairyUpdates === updates) delete globalThis.__dshFairyUpdates;
          }, 'dsh-fairy-visual update diagnostics');
        }
      } catch {
        /* storage unavailable */
      }
      if (typeof window !== 'undefined' && typeof process !== 'undefined' && process.env?.NODE_ENV === 'development') {
        window.__fairyVisualLifecycle = {
          inspectController: () => controller.lifecycle?.inspect?.() || [],
        };
      }
      ctx.effect(() => () => controller.dispose(), 'dsh-fairy-visual controller');
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'dsh-fairy-visual-stage', order: 10 }, () => jsx(StageHost, { controller })));
      ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({ name: 'conversation.session.header.utilities', id: 'dsh-fairy-session-metrics', order: 80 }, () => jsx(SessionMetricsControl, { controller })));
      ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({ name: 'conversation.session.header.utilities', id: 'dsh-fairy-visual-toggle', order: 90 }, () => jsx(Toggle, { controller })));
      ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'dsh-fairy-visual', order: 45, label: () => 'Fairy 控制台' }, () => jsx(Settings, { controller, identitySettings, personaSettings, updates })));
      }, { surface: 'client' });
    }

    return { apply };
}
export default {
  apply: (ctx: FairyClientContext) => createVisualConsumer().apply(ctx),
  inject: ['slots', 'sessions', 'uiSession', 'theme'],
  name: 'dsh-fairy-visual',
};
