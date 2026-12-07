import { spawnSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(fileURLToPath(import.meta.url), '../..')
const logs = path.join(root, 'audit/logs')
await mkdir(logs, { recursive: true })
const host = path.join(root, '.dsh-dev-home/audit-host')
const modules = process.env.DSH_AUTH_TEST_MODULES || path.join(host, 'node_modules')
async function run(name, command, args, env = process.env) {
  const result = spawnSync(command, args, { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: command === 'npm.cmd' })
  await writeFile(path.join(logs, `${name}.log`), [result.stdout || '', result.stderr || '', result.error ? String(result.error) : ''].join('\n'))
  if (result.status !== 0) throw new Error(`${name} 失败，完整输出：audit/logs/${name}.log`)
  console.log(`PASS ${name}`)
}
try {
  await readFile(path.join(modules, '@deepseek-ai/dsh-client-connection/package.json'))
  await readFile(path.join(modules, '@deepseek-ai/dsh-host-webserver/package.json'))
} catch {
  if (process.env.DSH_AUTH_TEST_MODULES) throw new Error('DSH_AUTH_TEST_MODULES 下缺少官方宿主验证包')
  await mkdir(host, { recursive: true })
  await run('host-install', process.platform === 'win32' ? 'npm.cmd' : 'npm', [
    'install', '--prefix', host, '--ignore-scripts', '--no-audit', '--no-fund',
    '@deepseek-ai/cordis@4.1.0', '@deepseek-ai/dsh-client-connection@0.2.2-rc.5', '@deepseek-ai/dsh-host-webserver@0.2.2-rc.5',
  ])
}
await run('refactor', process.execPath, ['tools/verify-refactor.mjs'])
await run('host-auth', process.execPath, ['tools/audit-host-auth.mjs'], { ...process.env, DSH_AUTH_TEST_MODULES: modules })
await run('browser', process.execPath, ['tools/audit-browser.mjs'])
await run('finalize', process.execPath, ['tools/finalize-audit.mjs'])
await run('report', process.execPath, ['tools/audit-report-check.mjs'])
