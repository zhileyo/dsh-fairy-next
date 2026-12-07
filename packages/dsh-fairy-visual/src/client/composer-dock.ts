const COMPOSER_ATTR = 'data-dsh-fairy-composer-dock';
import clientModule0 from './dom-adapter';
const {
  OFFICIAL_ATTRIBUTES,
  conversationScrolls,
  chatFlows,
  inputScroll,
  sessionAgentPresetLabel,
  sessionHeaderActions,
} = clientModule0;
import clientModule1 from './composer-attachments';
const { attachmentSlot, attachmentRail, attachmentRailHeight, attachmentDockHeight } = clientModule1;
import clientModule2 from './lifecycle';
const { createLifecycleScope, claimSingleton } = clientModule2;
import clientModule3 from './dom-observer-manager';
const { createManagedMutationObserver, getDomObserverManager } = clientModule3;
import clientModule4 from './composer-native-controls';
const { placeNativeControlMarkers } = clientModule4;
import clientModule5 from './composer-material-layer';
const {
  createMaterialLayer,
  syncMaterialLayer: syncMaterialLayerModule,
  clearHoleContactGeometry,
} = clientModule5;
import clientModule6 from './composer-workspace-projection';
const {
  captureWorkspaceTemplate: captureWorkspaceTemplateModule,
  ensureWorkspaceProjection: ensureWorkspaceProjectionModule,
  syncWorkspaceProjectionMode: syncWorkspaceProjectionModeModule,
} = clientModule6;
import clientModule7 from './composer-inset-synchronizer';
const { createInsetSynchronizer } = clientModule7;
import clientModule8 from './chat-content-anchor';
const { createChatContentAnchor } = clientModule8;
import clientModule9 from './to-bottom-positioner';
const { createToBottomPositioner } = clientModule9;
import clientModule10 from './composer-session-rebinding';
const { createComposerSessionResolver } = clientModule10;
import clientModule11 from './composer-resize-controller';
const { createResizeController, HEIGHT_MIN, HEIGHT_MAX, CONTENT_MIN } = clientModule11;
import clientModule12 from './settings-write';
const { setControllerSetting, settingError } = clientModule12;
import clientModule13 from './mascot-scale-control';
const { createMascotScaleBase } = clientModule13;
import clientModule14 from './mascot-animation-speed-control';
const { createMascotAnimationSpeedBase } = clientModule14;
const MARKER_ATTRS = [
  COMPOSER_ATTR,
  'data-dsh-fairy-composer-row',
  'data-dsh-fairy-composer-tools',
  'data-dsh-fairy-composer-trailing',
  'data-dsh-fairy-composer-accessory',
  'data-dsh-fairy-composer-attachments',
  'data-dsh-fairy-composer-attachments-active',
  'data-dsh-fairy-composer-bar-root',
  'data-dsh-fairy-composer-bar-host',
  'data-dsh-fairy-composer-stack',
  'data-dsh-fairy-composer-workspace',
  'data-dsh-fairy-composer-chrome',
  'data-dsh-fairy-composer-send-control',
  'data-dsh-fairy-composer-interrupt-control',
  'data-dsh-fairy-composer-context-control',
  'data-dsh-fairy-composer-output-control',
  'data-dsh-fairy-composer-input-activity',
  'data-dsh-fairy-composer-voice-control',
  'data-dsh-fairy-composer-model-control',
  'data-dsh-fairy-composer-native-model-control',
  'data-dsh-fairy-composer-reasoning-control',
  'data-dsh-fairy-composer-command-control',
  'data-dsh-fairy-composer-access-control',
  'data-dsh-fairy-composer-workspace-control',
  'data-dsh-fairy-composer-mode-control',
  'data-dsh-fairy-model-menu-open',
];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function clearMarker(node, name) {
  if (node?.isConnected) node.removeAttribute(name);
}

function clearMarkerTree(root, name) {
  clearMarker(root, name);
  root?.querySelectorAll?.(`[${name}]`).forEach((node) => clearMarker(node, name));
}

// Lifecycle: composer dock
// Owner: document
// Contract: lifecycle-ownership.json#owners[subsystem=composer dock]
// Remount: claimSingleton(composer-dock); restoreSeat clears node-local bindings.
function mountComposerDock(controller) {
  const lifecycle = claimSingleton(document, 'composer-dock', createLifecycleScope('composer-dock'));
  const domObserverManager = getDomObserverManager(document);
  let disposed = false;
  let frame = 0;
  let structureFrame = 0;
  let observer = null;
  let headerObserver = null;
  let resizeObserver = null;
  let conversation = null;
  let surface = null;
  let observedHeaderActions = null;
  let seat = null;
  let card = null;
  let clearControls = () => {};
  let mascotScaleBase = null;
  let mascotAnimationSpeedBase = null;
  let previousSeatStyle = null;
  let height = HEIGHT_MIN;
  let workspaceTemplate = null;
  let workspaceProjection = null;
  let materialLayer = null;
  let pendingPersistedHeight = null;
  const layoutFrameKey: Record<string, any> = {};
  const structureFrameKey: Record<string, any> = {};
  const sessionResolver = createComposerSessionResolver(document);

  const snapshot = () => controller.getSnapshot?.() || { settings: {} };
  const enabled = () => Boolean(snapshot().settings?.enabled);
  const readHeight = () => clamp(Number(snapshot().settings?.composerDockHeight) || HEIGHT_MIN, HEIGHT_MIN, HEIGHT_MAX);
  const effectiveHeight = () => pendingPersistedHeight ?? readHeight();
  const maximumDockHeight = () => {
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    return Math.max(HEIGHT_MIN, Math.min(HEIGHT_MAX, viewportHeight - CONTENT_MIN));
  };
  const renderedHeight = () => attachmentDockHeight(
    height,
    attachmentRailHeight(attachmentSlot(card)),
    HEIGHT_MIN,
    maximumDockHeight(),
  );

  const schedule = () => {
    if (!frame && !disposed) frame = domObserverManager.scheduleFrame(layoutFrameKey, sync);
  };
  const scheduleStructure = () => {
    if (!structureFrame && !disposed) structureFrame = domObserverManager.scheduleFrame(structureFrameKey, bind);
  };
  const bindHeaderObserver = () => {
    const nextHeaderActions = sessionHeaderActions(conversation);
    if (nextHeaderActions === observedHeaderActions) return;
    headerObserver?.disconnect();
    observedHeaderActions = nextHeaderActions;
    if (headerObserver && observedHeaderActions) {
      headerObserver.observe(observedHeaderActions, { characterData: true, subtree: true });
    }
  };

  // Lifecycle: short-content anchoring, scroll insets and to-bottom position
  // Owner: current composer conversation and seat
  // Contract: lifecycle-ownership.json#owners[subsystem=short-content anchoring, scroll insets and to-bottom position]
  const insetSynchronizer = createInsetSynchronizer({
    getScrollNodes: () => conversationScrolls(conversation),
    getHeight: renderedHeight,
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (id) => cancelAnimationFrame(id),
    isDisposed: () => disposed,
  });
  const clearScrollInsets = () => insetSynchronizer.clear();
  const scheduleScrollInsets = () => insetSynchronizer.schedule();
  const flushScrollInsets = () => insetSynchronizer.flush();
  const contentAnchor = createChatContentAnchor({
    getFlowNodes: () => chatFlows(conversation),
    getComposerNode: () => seat,
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (id) => cancelAnimationFrame(id),
    isDisposed: () => disposed,
  });
  const toBottomPositioner = createToBottomPositioner({
    getScrollNodes: () => conversationScrolls(conversation),
    getComposerNode: () => seat,
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (id) => cancelAnimationFrame(id),
    isDisposed: () => disposed,
  });

  const removeMaterialLayer = () => {
    materialLayer?.remove();
    clearHoleContactGeometry(card);
    materialLayer = null;
  };

  const ensureMaterialLayer = () => {
    if (!card) return null;
    if (materialLayer?.isConnected && materialLayer.parentElement === card) return materialLayer;
    removeMaterialLayer();
    materialLayer = createMaterialLayer(card);
    return materialLayer;
  };

  const syncMaterialLayer = () => {
    const layer = ensureMaterialLayer();
    syncMaterialLayerModule(layer, inputScroll(card), [attachmentRail(attachmentSlot(card))]);
  };

  const restoreSeat = ({ clearWorkspaceTemplate = false } = {}) => {
    contentAnchor.clear();
    toBottomPositioner.clear();
    // The scroll inset belongs to the previous conversation binding, not to
    // the current seat reference. A mode/phase transition can clear `seat`
    // first; cleanup must still remove every Fairy-owned inline inset before
    // normal mode regains layout ownership.
    clearScrollInsets();
    // Disabling HDD or replacing the official seat must release the observer
    // before dropping the surface reference. Otherwise a detached surface can
    // keep the dock lifecycle alive and continue scheduling layout work.
    resizeObserver?.disconnect();
    resizeObserver = null;
    conversation = null;
    surface = null;
    if (clearWorkspaceTemplate) workspaceTemplate = null;
    if (!seat) return;
    workspaceProjection?.remove();
    workspaceProjection = null;
    removeMaterialLayer();
    removeMascotScaleBase();
    removeMascotAnimationSpeedBase();
    removeLegacyVoiceDensityMarker();
    seat.querySelector('[data-dsh-fairy-composer-stack="true"]')?.removeAttribute('data-dsh-fairy-model-menu-open');
    // Clear the complete owned marker tree. A replacement can leave a marker
    // on a descendant that is no longer reachable through the current owner
    // disposer, so clearing only the seat itself is insufficient.
    MARKER_ATTRS.forEach((name) => clearMarkerTree(seat, name));
    clearControls();
    if (previousSeatStyle) {
      Object.entries(previousSeatStyle as Record<string, { value: string; priority: string }>).forEach(([name, { value, priority }]) => {
        if (value) seat.style.setProperty(name, value, priority);
        else seat.style.removeProperty(name);
      });
    } else {
      ['left', 'width', 'height', 'bottom', 'top', 'position', 'z-index', '--dsh-fairy-composer-height', '--dsh-fairy-composer-model-width'].forEach((name) => seat.style.removeProperty(name));
    }
    previousSeatStyle = null;
    removeHandle();
    seat = null;
    card = null;
  };

  const resizeController = createResizeController({
    isEnabled: enabled,
    getSeat: () => seat,
    getHeight: () => height,
    getRenderedHeight: renderedHeight,
    setHeight: (next) => { height = next; },
    schedule,
    scheduleInsets: scheduleScrollInsets,
    flushInsets: flushScrollInsets,
    persistHeight: (next) => {
      pendingPersistedHeight = next;
      const result = setControllerSetting(controller, 'composerDockHeight', next);
      result.then(() => {
        // A successful setter can resolve before its store notification. Keep
        // the committed geometry authoritative until the snapshot catches up.
        if (readHeight() === next) pendingPersistedHeight = null;
        schedule();
      }).catch((error) => {
        settingError('composerDockHeight', error);
        pendingPersistedHeight = null;
        schedule();
      });
      return result;
    },
  });
  const removeHandle = () => resizeController.unmount();
  const createHandle = () => resizeController.mount();
  const updateHandle = () => resizeController.updateHandle();
  const removeLegacyMascotScaleControl = () => {
    seat?.querySelectorAll?.('[data-dsh-fairy-mascot-scale-control="true"]').forEach((node) => {
      if (!node.closest?.('[data-dsh-fairy-mascot-scale-base="true"]')) node.remove();
    });
  };
  const removeMascotScaleBase = () => {
    mascotScaleBase?.dispose?.();
    mascotScaleBase = null;
    seat?.querySelectorAll?.('[data-dsh-fairy-mascot-scale-base="true"]').forEach((node) => node.remove());
  };
  const removeMascotAnimationSpeedBase = () => {
    mascotAnimationSpeedBase?.dispose?.();
    mascotAnimationSpeedBase = null;
    seat?.querySelectorAll?.('[data-dsh-fairy-mascot-animation-speed-base="true"]').forEach((node) => node.remove());
  };
  const ensureMascotAnimationSpeedBase = () => {
    if (!card) return;
    if (mascotAnimationSpeedBase?.node?.isConnected && mascotAnimationSpeedBase.host === card) return;
    removeMascotAnimationSpeedBase();
    mascotAnimationSpeedBase = createMascotAnimationSpeedBase(card, document, {
      initialRate: Number(snapshot().settings?.mascotAnimationSpeed) || 1,
      onChange: (rate) => {
        const result = setControllerSetting(controller, 'mascotAnimationSpeed', rate);
        result.catch((error) => settingError('mascotAnimationSpeed', error));
        return result;
      },
    });
  };
  const ensureMascotScaleBase = () => {
    if (!card) return;
    if (mascotScaleBase?.node?.isConnected && mascotScaleBase.host === card) return;
    removeMascotScaleBase();
    mascotScaleBase = createMascotScaleBase(card, controller);
  };
  const removeLegacyVoiceDensityMarker = (node = card) => {
    node?.removeAttribute?.('data-dsh-fairy-composer-voice-density');
  };
  // The native reasoning menu lives inside the composer stack, while the
  // resize handle is a sibling with a higher local z-index. Reflect the menu's
  // open state on the stack so CSS can raise the complete interactive context
  // without relying on relationship selectors or changing closed-state geometry.
  const syncReasoningMenuLayer = () => {
    const stack = seat?.querySelector('[data-dsh-fairy-composer-stack="true"]');
    if (!stack) return;
    const open = Boolean(stack.querySelector('[data-dsh-fairy-composer-reasoning-control="true"] [role="menu"], [data-dsh-fairy-composer-reasoning-control="true"] [aria-expanded="true"]'));
    if (open) {
      stack.setAttribute('data-dsh-fairy-model-menu-open', 'true');
      seat.setAttribute('data-dsh-fairy-model-menu-open', 'true');
    } else {
      stack.removeAttribute('data-dsh-fairy-model-menu-open');
      seat.removeAttribute('data-dsh-fairy-model-menu-open');
    }
  };

  const captureWorkspaceTemplate = (workspaceRow) => {
    const nextTemplate = captureWorkspaceTemplateModule(workspaceRow);
    if (nextTemplate) workspaceTemplate = nextTemplate;
  };

  const ensureWorkspaceProjection = (stack, workspaceRow) => {
    workspaceProjection = ensureWorkspaceProjectionModule(stack, workspaceRow, workspaceTemplate, workspaceProjection);
    syncWorkspaceProjectionModeModule(workspaceProjection, sessionAgentPresetLabel(conversation));
  };

  function sync() {
    frame = 0;
    if (!enabled()) {
      // The official workspace row can be absent for the first HDD remount
      // frame. Keep its last verified template through a user mode round trip
      // so ensureWorkspaceProjection() can preserve the persistent folder and
      // model-mode row until the official control is available again.
      restoreSeat();
      return;
    }
    const resolvedSession = sessionResolver.resolve();
    const currentConversation = resolvedSession.conversation;
    const currentSeat = resolvedSession.seat;
    const currentCard = resolvedSession.card;
    if (!currentConversation || !currentSeat || !currentCard) {
      // Preserve the last committed surface through the runtime's intentional
      // phase gap, but dispose it immediately if the official node was
      // actually detached. This avoids a visual blink without retaining an
      // orphaned owner after a real replacement.
      if (seat && (!seat.isConnected || !card?.isConnected)) restoreSeat();
      contentAnchor.clear();
      return;
    }
    if (currentConversation !== conversation || currentSeat !== seat) {
      restoreSeat();
      conversation = currentConversation;
      seat = currentSeat;
      card = currentCard;
      removeLegacyVoiceDensityMarker();
      previousSeatStyle = {};
      ['left', 'width', 'height', 'bottom', 'top', 'position', 'z-index', '--dsh-fairy-composer-height', '--dsh-fairy-composer-model-width'].forEach((name) => {
        previousSeatStyle[name] = {
          value: seat.style.getPropertyValue(name),
          priority: seat.style.getPropertyPriority(name),
        };
      });
      seat.setAttribute(COMPOSER_ATTR, 'true');
      clearControls = placeNativeControlMarkers(card);
      createHandle();
    } else if (currentCard !== card) {
      clearControls();
      workspaceProjection?.remove();
      workspaceProjection = null;
      removeMaterialLayer();
      removeMascotScaleBase();
      removeMascotAnimationSpeedBase();
      removeLegacyVoiceDensityMarker(card);
      card = currentCard;
      removeLegacyVoiceDensityMarker();
      clearControls = placeNativeControlMarkers(card);
    }
    removeLegacyMascotScaleControl();
    ensureMascotScaleBase();
    ensureMascotAnimationSpeedBase();
    syncContextPosition();
    const workspaceRow = seat?.querySelector('[data-dsh-fairy-composer-workspace="true"]:not([data-dsh-fairy-composer-workspace-projection="true"])');
    if (workspaceRow) captureWorkspaceTemplate(workspaceRow);
    const stack = seat?.querySelector('[data-dsh-fairy-composer-stack="true"]');
    ensureWorkspaceProjection(stack, workspaceRow);
    syncReasoningMenuLayer();
    const currentSurface = resolvedSession.surface;
    if (currentSurface !== surface) {
      resizeObserver?.disconnect();
      surface = currentSurface;
      if (surface && typeof ResizeObserver === 'function') {
        resizeObserver = new ResizeObserver(schedule);
        resizeObserver.observe(surface);
      }
    }
    const rect = surface?.getBoundingClientRect();
    if (!rect || rect.width < 1 || rect.height < 1) return;
    // The resize controller owns the live drag state. The persisted setting is
    // intentionally written only on pointerup; reading it while dragging would
    // overwrite every pointer move on the next RAF.
    if (!resizeController.dragging) height = readHeight();
    if (!resizeController.dragging && pendingPersistedHeight !== null) height = pendingPersistedHeight;
    // macOS 分隔线占半个像素，独立取整左右边界会让输入坞越过会话列。
    seat.style.setProperty('left', `${rect.left}px`);
    seat.style.setProperty('width', `${rect.width}px`);
    const displayHeight = renderedHeight();
    seat.style.setProperty('height', `${Math.round(displayHeight)}px`);
    seat.style.setProperty('--dsh-fairy-composer-height', `${Math.round(displayHeight)}px`);
    syncMaterialLayer();
    insetSynchronizer.flush();
    contentAnchor.flush();
    toBottomPositioner.flush();
    updateHandle();
  }

  function bind() {
    structureFrame = 0;
    if (!enabled()) return;
    const nextSession = sessionResolver.resolve();
    // 宿主替换输入卡片时在下一次绘制前接管新节点，避免露出原始控件行。
    if (nextSession.seat !== seat || nextSession.card !== card || nextSession.conversation !== conversation) {
      domObserverManager.cancelFrame(layoutFrameKey);
      frame = 0;
      sync();
    }
    const nextConversation = nextSession.conversation;
    const nextSurface = nextSession.surface;
    if (nextConversation !== conversation || nextSurface !== surface) {
      resizeObserver?.disconnect();
      conversation = nextConversation;
      surface = nextSurface;
      if (conversation && typeof ResizeObserver === 'function') {
        resizeObserver = new ResizeObserver(schedule);
        if (surface) resizeObserver.observe(surface);
      }
    }
    bindHeaderObserver();
    if (seat && card) {
      clearControls();
      clearControls = placeNativeControlMarkers(card);
      removeLegacyMascotScaleControl();
      syncContextPosition();
    }
    const workspaceRow = seat?.querySelector('[data-dsh-fairy-composer-workspace="true"]:not([data-dsh-fairy-composer-workspace-projection="true"])');
    if (workspaceRow) captureWorkspaceTemplate(workspaceRow);
    ensureWorkspaceProjection(seat?.querySelector('[data-dsh-fairy-composer-stack="true"]'), workspaceRow);
    syncReasoningMenuLayer();
    contentAnchor.schedule();
    toBottomPositioner.schedule();
    schedule();
  }

  function syncContextPosition() {
    if (!seat || !card) return;
    const model = card.querySelector('[data-dsh-fairy-composer-model-control="true"]');
    const width = model?.getBoundingClientRect().width || 0;
    const value = `${width}px`;
    if (seat.style.getPropertyValue('--dsh-fairy-composer-model-width') !== value) {
      seat.style.setProperty('--dsh-fairy-composer-model-width', value);
    }
  }

  const mutationObserver = createManagedMutationObserver((records) => {
    const headerPresetChanged = (record) => {
      const actions = sessionHeaderActions(conversation);
      const target = record.target?.nodeType === 1 ? record.target : record.target?.parentElement;
      return Boolean(actions && target && (target === actions || actions.contains?.(target)));
    };
    const composerStructureChanged = (record) => {
      if (record.type === 'characterData') return headerPresetChanged(record);
      if (record.type === 'childList') {
        const target = record.target?.nodeType === 1 ? record.target : record.target?.parentElement;
        if (target?.closest?.(`[${OFFICIAL_ATTRIBUTES.composerSeat}]`)) return true;
        // A session switch can replace the complete conversation subtree. In
        // that case the mutation target is outside the old composer seat, so
        // inspect the inserted or removed subtree before retaining references.
        return [...record.addedNodes, ...record.removedNodes].some((node) => node.nodeType === 1
          && (node.matches?.(`[${OFFICIAL_ATTRIBUTES.composerSeat}]`) || node.querySelector?.(`[${OFFICIAL_ATTRIBUTES.composerSeat}]`)));
      }
      // 工作区投影会写入自己的 aria-label，不能让它反过来触发同步投影。
      if (record.attributeName === 'aria-label') {
        return record.target?.tagName === 'BUTTON' && Boolean(record.target.closest?.('[data-composer-card]'));
      }
      return record.attributeName === OFFICIAL_ATTRIBUTES.phase || record.attributeName === OFFICIAL_ATTRIBUTES.composerSeat || record.attributeName === OFFICIAL_ATTRIBUTES.slot || record.attributeName === 'aria-expanded' || record.attributeName === 'data-sending';
    };
    if (records.some((record) => headerPresetChanged(record) || composerStructureChanged(record))) bind();
    if (records.some((record) => record.attributeName === 'aria-expanded' || record.type === 'childList')) syncReasoningMenuLayer();
  });
  observer = mutationObserver;
  mutationObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: [OFFICIAL_ATTRIBUTES.phase, OFFICIAL_ATTRIBUTES.composerSeat, OFFICIAL_ATTRIBUTES.slot, 'aria-expanded', 'data-sending', 'aria-label'] });
  headerObserver = createManagedMutationObserver(scheduleStructure);
  lifecycle.add(() => mutationObserver.disconnect(), 'composer-dock:structure-observer');
  window.addEventListener('resize', schedule, { passive: true });
  window.visualViewport?.addEventListener('resize', schedule, { passive: true });
  lifecycle.add(() => window.removeEventListener('resize', schedule), 'composer-dock:window-resize');
  lifecycle.add(() => window.visualViewport?.removeEventListener('resize', schedule), 'composer-dock:viewport-resize');
  const off = controller.subscribe?.(() => {
    height = effectiveHeight();
    if (pendingPersistedHeight !== null && readHeight() === pendingPersistedHeight) pendingPersistedHeight = null;
    schedule();
  });
  bind();

  const cleanup = () => {
    disposed = true;
    domObserverManager.cancelFrame(layoutFrameKey);
    domObserverManager.cancelFrame(structureFrameKey);
    observer?.disconnect();
    headerObserver?.disconnect();
    observedHeaderActions = null;
    resizeObserver?.disconnect();
    off?.();
    window.removeEventListener('resize', schedule);
    window.visualViewport?.removeEventListener('resize', schedule);
    toBottomPositioner.clear();
    restoreSeat({ clearWorkspaceTemplate: true });
  };
  lifecycle.add(cleanup, 'composer-dock:dispose');
  return () => lifecycle.dispose();
}

export default { mountComposerDock };
