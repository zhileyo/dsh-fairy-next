import { chmod, mkdir, open, rename, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

const queues = new Map();
/** 读、合并、写必须在同一队列内，否则唯一临时文件仍会丢字段。 */
export function serializeFile(file, action) {
  const previous = queues.get(file) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(action);
  queues.set(file, next);
  return next.finally(() => { if (queues.get(file) === next) queues.delete(file); });
}
const RETRYABLE_RENAME = new Set(['EPERM', 'EACCES', 'EBUSY']);
/** Windows 上目标可能正被索引/扫描短暂占用，覆盖式 rename 会以 EPERM 失败；退避重试即可，超过次数再抛出。 */
export async function replaceFile(temporary, file) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(temporary, file);
      return;
    } catch (error) {
      if (!RETRYABLE_RENAME.has(error?.code) || attempt >= 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** attempt));
    }
  }
}
export async function writePrivateFile(file, content) {
  const directory = dirname(file);
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  let handle;
  try {
    handle = await open(temporary, 'wx', 0o600);
    await handle.writeFile(content);
    await handle.close();
    handle = null;
    await replaceFile(temporary, file);
    await chmod(file, 0o600);
  } finally {
    try { await handle?.close(); } finally {
      try { await unlink(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }
}
export function writePrivateJson(file, value) {
  return writePrivateFile(file, `${JSON.stringify(value, null, 2)}\n`);
}
