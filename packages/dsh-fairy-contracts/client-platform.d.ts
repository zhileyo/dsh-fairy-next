/** 固定宿主 0.2.2-rc.5 的平台模块，仅描述本套件实际用到的导出。 */
declare module '@deepseek-ai/dsh-client-ui-primitives' {
  import type { ComponentType } from 'react'
  export const Tooltip: ComponentType<any>
  export const IconPauseOutline16: ComponentType<any>
  export const IconPlayOutline16: ComponentType<any>
  export const IconStopFill16: ComponentType<any>
}
declare var require: (id: string) => any
declare var module: { exports: any }
interface Window {
  __fairyVisualLifecycle?: any
  __fairyVisualCapability?: any
  webkitAudioContext?: typeof AudioContext
}
interface SVGSVGElement { _dshMaterial?: any }
interface Error { code?: string }
