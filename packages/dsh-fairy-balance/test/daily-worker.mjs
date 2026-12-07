import { createBalanceRuntime } from '../lib/index.js'
const [home, id, count] = process.argv.slice(2)
const time = Date.parse('2026-12-02T02:00:00Z')
const runtime = createBalanceRuntime({ home, now: () => new Date(time) })
const session = { id, snapshotEvents: () => [{ type: 'request/context', data: { provider: 'deepseek', model: 'deepseek-flash' } }] }
for (let index = 0; index < Number(count); index++) {
  await runtime.recordUsage(session, { type: 'assistant/message', seq: index, time, data: { usage: { inputTokens: 1 } } })
}
runtime.dispose()
