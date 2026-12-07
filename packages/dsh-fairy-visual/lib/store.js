import { mkdir, open, rename, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

const queues = new Map()
export function serialize(file, action) {
  const next = (queues.get(file) ?? Promise.resolve()).catch(() => {}).then(action)
  queues.set(file, next)
  return next.finally(() => { if (queues.get(file) === next) queues.delete(file) })
}
export async function writeJson(file, value) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
  let handle
  try {
    handle = await open(temporary, 'wx', 0o600)
    await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`)
    await handle.close()
    handle = null
    await rename(temporary, file)
  } finally {
    await handle?.close()
    await unlink(temporary).catch((error) => { if (error.code !== 'ENOENT') throw error })
  }
}
