import { spawnSync } from 'node:child_process'
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

// 所有原始输出先保存，再汇总；失败也留完整日志供复核。
const root = path.resolve(fileURLToPath(import.meta.url), '../..')
const directory = path.join(root, 'docs/refactor')
await mkdir(path.join(directory, 'logs'), { recursive: true })
const tests = []
for (const entry of await readdir(path.join(root, 'packages'), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const name = entry.name
  try {
    for (const file of await readdir(path.join(root, 'packages', name, 'test'))) {
      if (file.endsWith('.test.js')) tests.push(`packages/${name}/test/${file}`)
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error }
}
const checks = [
  ['typecheck', ['node_modules/typescript/bin/tsc', '--noEmit']],
  ['strict-contracts', ['node_modules/typescript/bin/tsc', '--noEmit', '-p', 'tsconfig.contracts.json']],
  ['build', ['tools/build-all.mjs']],
  ['module-loader', ['tools/verify-build.mjs']],
  ['tests', ['--test', '--test-timeout=20000', ...tests]],
  ['literals', ['tools/check-client-literals.mjs']],
  ['offline-pack', ['tools/pack-all.mjs', '--install-test']],
]
if (process.argv.includes('--browser')) checks.push(['browser', ['tools/refactor-browser.mjs']])
const results = []
for (const [name, arguments_] of checks) {
  const started = Date.now()
  const execution = spawnSync(process.execPath, arguments_, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  const log = [execution.stdout ?? '', execution.stderr ?? '', execution.error ? String(execution.error) : ''].join('\n')
  await writeFile(path.join(directory, 'logs', `${name}.log`), log)
  results.push({ name, command: `node ${arguments_.join(' ')}`, status: execution.status === 0 ? 'passed' : 'failed', durationMs: Date.now() - started, log: `logs/${name}.log` })
  console.log(`${execution.status === 0 ? 'PASS' : 'FAIL'} ${name}`)
  if (execution.status !== 0) break
}
const bundles = []
for (const name of ['startup', 'balance', 'dock', 'visual', 'speech']) {
  const packageName = `dsh-fairy-${name}`
  const modern = await readFile(path.join(root, 'packages', packageName, 'lib/client.js'))
  const legacy = await readFile(path.join(directory, 'baseline', `${packageName}.js`))
  bundles.push({ name: packageName, bytes: modern.length, baselineBytes: legacy.length, sha256: createHash('sha256').update(modern).digest('hex') })
}
const testLog = await readFile(path.join(directory, 'logs/tests.log'), 'utf8').catch(() => '')
const count = results.some((result) => result.name === 'tests') ? Number(testLog.match(/(?:#|ℹ) tests (\d+)/)?.[1] ?? 0) : 0
const browser = JSON.parse(await readFile(path.join(directory, 'browser/results.json'), 'utf8').catch(() => 'null'))
const browserValid = browser && bundles.every((bundle) => browser.bundleHashes?.[bundle.name] === bundle.sha256)
  && !results.some((result) => result.name === 'browser' && result.status !== 'passed')
const passed = (...names) => names.every((name) => results.some((result) => result.name === name && result.status === 'passed'))
const report = {
  recordedAt: new Date().toISOString(),
  node: process.version,
  fixedHost: '@deepseek-ai/dsh@0.2.2-rc.5',
  suiteVersion: '0.1.5',
  checks: results,
  testCount: count,
  bundles,
  browser: browserValid ? { result: 'browser/results.json', host: 'mock', scenarioCount: browser.results.length, snapshotPairs: browser.results.reduce((sum, scenario) => sum + scenario.snapshots.length, 0), excluded: browser.excluded } : { status: 'not-run-or-stale-or-failed' },
  milestones: {
    M0: passed('tests') ? 'passed' : 'verification-incomplete',
    M1: passed('typecheck', 'strict-contracts', 'build', 'module-loader') ? 'passed' : 'verification-incomplete',
    M2: passed('tests', 'build') ? 'code-and-targeted-tests-passed' : 'verification-incomplete',
    M3: passed('tests', 'strict-contracts', 'build') ? 'code-and-targeted-tests-passed' : 'verification-incomplete',
    M4: passed('tests', 'literals', 'offline-pack') && browserValid ? 'partial-real-host-and-full-matrix-pending' : 'verification-incomplete',
    M5: 'pending',
    M6: 'not-started',
  },
  limitations: ['存量兼容 TypeScript 暂不强制 noImplicitAny/strictNullChecks', '真实宿主全矩阵、输入坞、吉祥物、模型与音频未验收', '静态文案比对允许移除未调用的旧辅助函数与 CommonJS 元数据'],
}
await writeFile(path.join(directory, 'verification.json'), JSON.stringify(report, null, 2) + '\n')
if (results.some((result) => result.status !== 'passed')) process.exitCode = 1
