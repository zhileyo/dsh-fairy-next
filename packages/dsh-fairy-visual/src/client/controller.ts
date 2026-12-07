import type { SettingsHandle } from '../../../dsh-fairy-contracts/client-services';
import type { ThemeRuntime } from '@deepseek-ai/dsh-client-ui-theme/client';
import * as constants from './constants';
import { deriveSessionActivity } from './utils';
import type { createDocumentModeProjection } from './utils';
import mascotModule from './mascot-runtime';
import lifecycleModule from './controller-lifecycle';
import normalizerModule from './settings-normalizer';
import transitionsModule from './visual-transitions';
const { DEFAULT, MODE_ATTR, POWER_MODE_ATTR, THEME_ATTR, ACCENT_ATTR, STYLE_ID } = constants;
const { createMascotRuntime } = mascotModule;
const { ownControllerLifecycle, disposeControllerLifecycle } = lifecycleModule;
const { migrateVisualSettings, normalizeSetting } = normalizerModule;
const { createVisualTransitions } = transitionsModule;
export class Controller {
      declare settings: SettingsHandle;
      declare sessionSource: any;
      declare modeTransition: ReturnType<ReturnType<typeof createVisualTransitions>['createModeTransition']>;
      declare sessionTransition: ReturnType<ReturnType<typeof createVisualTransitions>['createSessionTransition']>;
      declare themeTransition: ReturnType<ReturnType<typeof createVisualTransitions>['createThemeTransition']>;
      declare listeners: Set<() => void>;
      declare session: any;
      declare boundSessionId: string | undefined;
      declare hasBoundSession: boolean;
      declare state: { settings: ReturnType<typeof migrateVisualSettings>; activity: string; lifecycle: string; sessionId?: string };
      declare lastGoodSettings: ReturnType<typeof migrateVisualSettings>;
      declare listOff: () => void;
      declare settingsOff: () => void;
      declare lifecycle: any;
      declare sessionOff: (() => void) | null;
      declare visualTransitions: ReturnType<typeof createVisualTransitions>;
      declare mascotRuntime: ReturnType<typeof createMascotRuntime>;
      declare hostTheme: ThemeRuntime;
      declare modeProjection: ReturnType<typeof createDocumentModeProjection>;

      constructor(settings: SettingsHandle, sessionSource, ports: { visualTransitions: ReturnType<typeof createVisualTransitions>; mascotRuntime: ReturnType<typeof createMascotRuntime>; modeProjection: ReturnType<typeof createDocumentModeProjection>; hostTheme: ThemeRuntime }) {
        const { visualTransitions, mascotRuntime } = ports;
        const { syncDocumentMode } = ports.modeProjection;
        this.visualTransitions = visualTransitions;
        this.mascotRuntime = mascotRuntime;
        this.hostTheme = ports.hostTheme;
        this.modeProjection = ports.modeProjection;
        this.settings = settings;
        this.sessionSource = sessionSource;
        this.modeTransition = visualTransitions.createModeTransition();
        this.sessionTransition = visualTransitions.createSessionTransition();
        this.themeTransition = visualTransitions.createThemeTransition(this.modeTransition);
        this.listeners = new Set<any>();
        this.session = null;
        this.boundSessionId = undefined;
        this.hasBoundSession = false;
        this.state = {
          settings: this.resolveSettings(settings.getSnapshot().value),
          activity: 'normal',
          lifecycle: 'idle',
          sessionId: undefined,
        };
        this.lastGoodSettings = this.state.settings;
        this.listOff = sessionSource.subscribe(() => this.bind());
        this.settingsOff = settings.subscribe(() => {
          const next = settings.getSnapshot();
          const normalized = this.resolveSettings(next.value);
          syncDocumentMode({ ...next, value: normalized });
          this.state = { ...this.state, settings: normalized };
          if (next.status !== 'saving') this.lastGoodSettings = normalized;
          this.emit();
        });
        this.lifecycle = ownControllerLifecycle(this);
        syncDocumentMode({ ...settings.getSnapshot(), value: this.state.settings });
        this.bind();
      }

      resolveSettings(value) {
        // 旧 theme 字段只保留落盘兼容；实际配色始终采用宿主解析后的深浅模式。
        return migrateVisualSettings({ ...DEFAULT, ...value, theme: this.hostTheme.getTheme().active.colorScheme });
      }

      syncHostTheme() {
        const theme = this.hostTheme.getTheme().active.colorScheme;
        if (theme === this.state.settings.theme) return;
        this.state = { ...this.state, settings: { ...this.state.settings, theme } };
        this.modeProjection.syncDocumentMode({ ...this.settings.getSnapshot(), value: this.state.settings });
        this.emit();
      }

      subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
      };

      getSnapshot = () => this.state;

      emit() {
        this.listeners.forEach((listener) => listener());
      }

      bind() {
        const id = this.sessionSource.currentId();
        const next = id == null ? null : this.sessionSource.binding(id)?.session || null;
        if (this.hasBoundSession && id !== this.boundSessionId && this.state.settings.enabled) this.sessionTransition.trigger();
        this.boundSessionId = id;
        this.hasBoundSession = true;
        if (next === this.session) return this.update();
        this.sessionOff?.();
        this.session = next;
        this.sessionOff = next?.subscribe(() => this.update()) || null;
        this.update();
      }

      update() {
        const snap = this.session?.getSnapshot?.();
        let activity = 'normal';
        let lifecycle = 'idle';
        // 导航已经切换而绑定尚在加载时，也必须立即丢弃上一会话的投影。
        const sessionId = this.boundSessionId ?? this.session?.sessionId;
        if (snap) {
          lifecycle = snap.running ? 'running' : snap.blank ? 'idle' : 'completed';
          activity = deriveSessionActivity(snap);
        }
        if (this.state.activity === activity && this.state.lifecycle === lifecycle && this.state.sessionId === sessionId) return;
        this.state = { ...this.state, activity, lifecycle, sessionId };
        this.emit();
      }

      set(field, value) {
        const normalized = normalizeSetting(field, value, this.state.settings);
        if (field === 'theme') {
          // 只调用宿主写入口，宿主负责持久化、系统模式与失败回滚，避免双份设置互相覆盖。
          return Promise.resolve().then(() => this.themeTransition.run(() => this.hostTheme.setTheme(normalized)));
        }
        if (field === 'enabled' && normalized !== this.state.settings.enabled) this.modeTransition.trigger();
        const write = () => this.settings.set(field, normalized);
        return Promise.resolve().then(write).catch((error) => {
          // 句柄已按剩余补丁重新发布；不能用旧控制器快照覆盖后续输入。
          throw error;
        });
      }

      dispose() {
        disposeControllerLifecycle(this.lifecycle);
        this.mascotRuntime?.dispose?.();
        document.documentElement.removeAttribute('data-dsh-fairy-visual');
        document.documentElement.removeAttribute(MODE_ATTR);
        document.documentElement.removeAttribute(POWER_MODE_ATTR);
        document.documentElement.removeAttribute(THEME_ATTR);
        document.documentElement.removeAttribute(ACCENT_ATTR);
        document.getElementById(STYLE_ID)?.remove();
        this.visualTransitions.removeFairyContainer();
      }
    }
