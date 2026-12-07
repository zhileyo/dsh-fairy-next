import { open, readFile, rename, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
const queues = new Map()

/** 每次在锁内读最新文件，避免不同实例或进程各自覆盖一份旧统计。 */
export function updateDaily(file, update) {
  const operation = (queues.get(file) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const lockFile = `${file}.lock`
    let lock
    const deadline = Date.now() + 10_000
    while (!lock) {
      try {
        lock = await open(lockFile, 'wx', 0o600)
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
        // 读取与删除之间可能已经换了持有者，自动删除遗留锁会破坏互斥。
        // 崩溃遗留锁必须在停止所有写入实例后清理；宁可拒写也不覆盖统计。
        if (Date.now() >= deadline) throw new Error('日统计写锁等待超时')
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
    }
    const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
    try {
      await lock.writeFile(JSON.stringify({ pid: process.pid }))
      let stored = null
      try { stored = JSON.parse(await readFile(file, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
      const value = update(stored)
      const handle = await open(temporary, 'wx', 0o600)
      try { await handle.writeFile(JSON.stringify(value)) } finally { await handle.close() }
      await rename(temporary, file)
      return value
    } finally {
      await lock.close()
      await unlink(temporary).catch((error) => { if (error.code !== 'ENOENT') throw error })
      await unlink(lockFile)
    }
  })
  queues.set(file, operation)
  return operation.finally(() => { if (queues.get(file) === operation) queues.delete(file) })
}
