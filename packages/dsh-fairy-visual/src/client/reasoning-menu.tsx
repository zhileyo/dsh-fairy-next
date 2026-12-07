import React, { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ModelDirectoryResolver } from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type { FairyClientContext, SettingsHandle } from '../../../dsh-fairy-contracts/client-services';
import { mountReasoningControl } from './reasoning-slider';

type Directory = ReturnType<ModelDirectoryResolver['directoryFor']>;
type MenuProps = {
  directory: Directory;
  settings: SettingsHandle;
  locked: boolean;
  reportFailure: (message: string) => void;
  t: (key: string, values?: Record<string, string>) => string;
};

function ReasoningMenu({ directory, settings, locked, reportFailure, t }: MenuProps) {
  const state = useSyncExternalStore(fn => directory.store.subscribe(fn), () => directory.store.getSnapshot());
  const visual = useSyncExternalStore(fn => settings.subscribe(fn), () => settings.getSnapshot());
  const host = useRef<HTMLDivElement>(null);
  const valueHost = useRef<HTMLDivElement>(null);
  const slider = useRef<ReturnType<typeof mountReasoningControl> | null>(null);
  const pendingFocus = useRef<HTMLElement | null>(null);
  // 档位只读当前模型的宿主元数据，不固定为四档，也不另存一份推理配置。
  const model = state.groups.find(group => group.id === state.current?.provider)?.models.find(model => model.id === state.current?.model);
  const reasoning = model?.reasoning;
  const choices = useMemo(() => reasoning === undefined ? [] : [
    ...(reasoning.defaultEffort === undefined ? [{ id: undefined, name: t('effort.providerDefault') }] : []),
    ...reasoning.efforts,
  ], [reasoning, t]);
  const current = state.current?.reasoningEffort ?? reasoning?.defaultEffort;
  const index = Math.max(0, choices.findIndex(choice => choice.id === current));
  const choiceKey = JSON.stringify([t('menu.effort'), reasoning?.defaultEffort, choices]);
  const enabled = visual.value.enabled === true && choices.length > 1;
  const busy = locked || state.pending !== null;
  // 宿主把保存态也合入槽位 locked；目录 pending 期间只阻止提交，不切换视觉禁用态。
  const hardLocked = locked && state.pending === null;
  const latest = useRef({ state, choices, busy, reportFailure, t });
  latest.current = { state, choices, busy, reportFailure, t };

  useLayoutEffect(() => {
    const node = host.current;
    if (!enabled || !node) return;
    const menu = node.closest<HTMLElement>('[role="menu"]');
    const trigger = [...document.querySelectorAll<HTMLElement>('button[aria-controls]')]
      .find(button => button.getAttribute('aria-controls') === menu?.id);
    const effortRow = [...(menu?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]') || [])]
      .find(button => button.firstElementChild?.textContent?.trim() === t('menu.effort'));
    effortRow?.setAttribute('data-dsh-fairy-inline-effort-replaced', '');
    const control = mountReasoningControl(node, choices.map(choice => choice.name), index, selected => {
      const { state, choices, busy, reportFailure, t } = latest.current;
      if (busy || !state.current) return;
      const effort = choices[selected]?.id;
      // 同值不提交；失败由宿主 Toast 提示，随后回到共享目录中的真实值。
      if ((state.current.reasoningEffort ?? reasoning?.defaultEffort) === effort) return;
      // 仅消除本滑条保存时的图标闪烁；模型切换仍使用宿主加载态。
      trigger?.setAttribute('data-dsh-fairy-effort-saving', '');
      void directory.select({
        provider: state.current.provider,
        model: state.current.model,
        ...(effort === undefined ? {} : { reasoningEffort: effort }),
      }).then(result => {
        if (result.ok === false) reportFailure(result.error.code === 'session/writer-held'
          ? t('error.sessionInUse')
          : t('error.action', { message: `${result.error.code}: ${result.error.message}` }));
      }).catch(error => reportFailure(t('error.action', { message: String(error) }))).finally(() => {
        trigger?.removeAttribute('data-dsh-fairy-effort-saving');
        const snapshot = directory.store.getSnapshot();
        const effort = snapshot.current?.reasoningEffort ?? reasoning?.defaultEffort;
        control.setValue(Math.max(0, choices.findIndex(choice => choice.id === effort)));
      });
    }, visual.value.chibiThumb === true, t('menu.effort'), valueHost.current ?? undefined);
    slider.current = control;
    control.setDisabled(hardLocked);
    control.setPending(state.pending !== null);
    // 原生菜单的行导航只认识按钮；将一级滑块加入导航，过滤已替换的隐藏行。
    const navigate = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const input = node.querySelector('input');
      if (event.key !== 'Tab' && (!['ArrowDown', 'ArrowUp'].includes(event.key) || event.target === input)) return;
      const items = [...(menu?.querySelectorAll<HTMLElement>('button[role="menuitem"],button[role="switch"],input[type="range"]') || [])]
        .filter(item => !item.matches(':disabled') && item.getBoundingClientRect().width > 0);
      const active = items.indexOf(document.activeElement as HTMLElement);
      if (active < 0 || !items.length) return;
      event.preventDefault();
      event.stopPropagation();
      items[(active + (event.shiftKey || event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length]?.focus();
    };
    menu?.addEventListener('keydown', navigate, true);
    return () => {
      menu?.removeEventListener('keydown', navigate, true);
      effortRow?.removeAttribute('data-dsh-fairy-inline-effort-replaced');
      trigger?.removeAttribute('data-dsh-fairy-effort-saving');
      control.dispose();
      slider.current = null;
      pendingFocus.current = null;
    };
    // 宿主投影刷新可能重新分配元数据对象；只有档位内容变化才重建，避免移除聚焦输入。
  }, [enabled, choiceKey, directory]);

  useLayoutEffect(() => {
    const input = host.current?.querySelector<HTMLInputElement>('input');
    if (hardLocked && input === document.activeElement) {
      const menu = host.current?.closest<HTMLElement>('[role="menu"]');
      const trigger = [...document.querySelectorAll<HTMLElement>('button[aria-controls]')]
        .find(button => button.getAttribute('aria-controls') === menu?.id);
      // 禁用聚焦的原生输入会产生 relatedTarget=null，宿主将其视为离开弹窗。
      // 仅真实锁定时交回入口；普通保存保持滑条焦点与视觉状态。
      trigger?.focus();
      pendingFocus.current = trigger || null;
    }
    if (state.pending === null) slider.current?.setValue(index);
    slider.current?.setDisabled(hardLocked);
    slider.current?.setPending(state.pending !== null);
    slider.current?.setChibi(visual.value.chibiThumb === true);
    if (!hardLocked && pendingFocus.current) {
      if (document.activeElement === pendingFocus.current) input?.focus();
      pendingFocus.current = null;
    }
  }, [index, hardLocked, state.pending, visual.value.chibiThumb]);
  if (!enabled) return null;
  return <div data-dsh-fairy-inline-effort="" data-disabled={hardLocked ? '' : undefined}>
    <div className="dsh-fairy-inline-effort-label">
      <span>{t('menu.effort')}</span>
      <div className="dsh-fairy-inline-effort-value" ref={valueHost} />
    </div>
    <div ref={host} />
  </div>;
}

export function registerReasoningMenu(ctx: FairyClientContext, settings: SettingsHandle) {
  ctx.inject(['modelDirectories'], scope => {
    const models = scope.get('modelDirectories') as ModelDirectoryResolver;
    const slots = (scope as FairyClientContext).slots;
    slots.inject('conversation.input.model.options', () => slots.register({
      name: 'conversation.input.model.options',
      id: 'dsh-fairy-inline-reasoning',
      order: -100,
      locale: 'model',
      inject: sessionId => ({ directory: models.directoryFor(sessionId) }),
    }, props => <ReasoningMenu {...props} settings={settings} />));
  });
}
