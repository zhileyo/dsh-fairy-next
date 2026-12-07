import type { Context } from '@deepseek-ai/cordis'
import type { ReactNode } from 'react'

export type Disposer = () => void
export interface ReadonlyStore<T> {
  getSnapshot(): T
  subscribe(listener: () => void): Disposer
}
export interface VoiceAvailability {
  available: boolean
  reason?: string
}
/** 只规定传输能力，播放策略与组件不依赖 HTTP Provider 的实现。 */
export interface FairySpeechTransport {
  prepare(markdown: string, signal?: AbortSignal): Promise<string[]>
  status(signal?: AbortSignal): Promise<VoiceAvailability>
  stream(text: string, signal?: AbortSignal): Promise<Response>
}
export interface ActiveSessionSelection {
  key: string
  epoch: number
}
export interface BrowserDockState {
  pollIntervalMs?: number
  instanceId?: string
  active: boolean
  revision: number
  status: string
  token?: string
  ownerSessionId?: string
  frameRevision?: number
  title?: string
  loading?: boolean
  error?: string
  takeoverAvailable?: boolean
  takeoverConsumed?: boolean
  tabs?: { index: number; title?: string; current?: boolean }[]
}
export interface SettingsSnapshot {
  value: Record<string, any>
  status?: 'loading' | 'saving' | 'error'
  error?: string
}
export interface SettingsHandle {
  namespace: string
  getSnapshot(): SettingsSnapshot
  subscribe(listener: (snapshot: SettingsSnapshot) => void): Disposer
  set(field: string, value: unknown): Promise<Record<string, any>>
  setMany(value: Record<string, unknown>): Promise<Record<string, any>>
  reload(): Promise<Record<string, any>>
  dispose(): void
}
/** 与 rc.5 服务并存的旧投影只用于保留迁移前行为，不视为官方 API。 */
export interface SessionsCompatibility {
  clear?: () => void
  list: ReadonlyStore<{
    phase?: string
    ids?: string[]
    byId?: Record<string, { id: string; blank?: boolean; cwd?: string }>
    current?: string
    [key: string]: unknown
  }>
  create(options?: { cwd?: string; workspaceId?: string }): Promise<string>
  binding(id: string): { session: ReadonlyStore<any>; [key: string]: any } | null | undefined
}
export interface SlotsCompatibility {
  inject(name: string, callback: () => unknown): unknown
  register(definition: Record<string, unknown>, render: (props?: any) => ReactNode): unknown
}
export interface FairyClientContext extends Context {
  slots: SlotsCompatibility
  sessions: SessionsCompatibility
  uiSession: {
    adapter: { current: ReadonlyStore<{ key?: string }> }
    current?: ReadonlyStore<{ key?: string }>
  }
  workspaces: {
    list: ReadonlyStore<{
      phase: string
      items: { workspaceId: string; sessionIds: string[]; path?: string }[]
    }>
  }
  uiWorkspace: {
    connectWorkspace(workspaceId: string): Promise<string>
    openSession(sessionId: string): void
    startSession(workspaceId?: string): void
  }
}
declare module '@deepseek-ai/cordis' {
  interface Context {
    fairySpeechTransport: FairySpeechTransport
  }
}
