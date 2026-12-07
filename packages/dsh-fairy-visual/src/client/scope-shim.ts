import type { SettingsHandle, SettingsSnapshot } from '../../../dsh-fairy-contracts/client-services'
const SETTINGS_ROUTE = '/dsh-fairy/settings'

function createSettingsHandle(namespace: string): SettingsHandle {
  let snapshot: SettingsSnapshot = { value: {}, status: 'loading' }
  let committed: Record<string, any> = {}
  let disposed = false
  const listeners = new Set<(snapshot: SettingsSnapshot) => void>()
  const requests = new Set<AbortController>()
  const pending: Record<string, unknown>[] = []
  const publish = (error?: string) => {
    if (disposed) return
    const value = { ...committed }
    for (const patch of pending) Object.assign(value, patch)
    snapshot = { value, status: pending.length ? 'saving' : error ? 'error' : undefined, error }
    for (const listener of [...listeners]) listener(snapshot)
    if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
      document.documentElement?.dispatchEvent(new CustomEvent('dsh-fairy-settings', { detail: { namespace, value } }))
    }
  }
  const request = async (init: RequestInit = {}) => {
    if (disposed) throw new DOMException('句柄已卸载', 'AbortError')
    const controller = new AbortController()
    requests.add(controller)
    const timer = setTimeout(() => controller.abort(), 10_000)
    controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
    try {
      const response = await fetch(`${SETTINGS_ROUTE}?ns=${encodeURIComponent(namespace)}`, {
        ...init, signal: controller.signal, credentials: 'same-origin', cache: 'no-store',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
      })
      if (!response.ok) throw new Error(`设置请求失败（${response.status}）`)
      const payload = await response.json()
      if (disposed || controller.signal.aborted) throw new DOMException('请求已取消', 'AbortError')
      if (!payload?.ok || !payload.value || typeof payload.value !== 'object') throw new Error('设置响应无效')
      return payload.value as Record<string, any>
    } finally {
      clearTimeout(timer)
      requests.delete(controller)
    }
  }
  const load = async () => {
    try { committed = await request(); publish() }
    catch (error) { if (!disposed) publish(String(error?.message ?? error)) }
    return snapshot.value
  }
  let queue: Promise<any> = load()
  const setMany = (value: Record<string, unknown>) => {
    if (disposed) return Promise.reject(new DOMException('句柄已卸载', 'AbortError'))
    const patch = { ...value }
    pending.push(patch)
    publish()
    const operation = queue.catch(() => {}).then(async () => {
      try {
        committed = await request({ method: 'PUT', body: JSON.stringify({ value: patch }) })
        pending.splice(pending.indexOf(patch), 1)
        publish()
        return snapshot.value
      } catch (error) {
        pending.splice(pending.indexOf(patch), 1)
        publish(String(error?.message ?? error))
        throw error
      }
    })
    queue = operation
    return operation
  }
  return {
    namespace, getSnapshot: () => snapshot,
    subscribe(listener) { if (disposed) return () => {}; listeners.add(listener); return () => listeners.delete(listener) },
    set: (field: string, value: unknown) => setMany({ [field]: value }),
    setMany,
    reload() { if (disposed) return Promise.resolve(snapshot.value); queue = queue.catch(() => {}).then(load); return queue },
    dispose() { disposed = true; requests.forEach((request) => request.abort()); requests.clear(); listeners.clear() },
  }
}
export default { createSettingsHandle, SETTINGS_ROUTE }
