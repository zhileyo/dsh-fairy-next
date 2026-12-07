import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

test('浏览器与服务端诊断签名均受256上限约束且淘汰过期项', async () => {
  for (const filename of ['diagnostics.js', 'client-diagnostics.cjs']) {
    let now = 100_000, maximum = 0, observed
    class BoundedMap extends Map {
      constructor() { super(); observed = this }
      set(key, value) { super.set(key, value); maximum = Math.max(maximum, this.size); return this }
    }
    const source = await readFile(new URL(`../${filename}`, import.meta.url), 'utf8')
    const code = filename.endsWith('.cjs') ? source : ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
    const exports = {}
    const sandbox = { exports, module: { exports }, Map: BoundedMap, Date: class extends Date { static now() { return now } }, console, performance }
    vm.runInNewContext(code, sandbox)
    const sink = { error() {}, warn() {}, info() {} }
    const api = sandbox.module.exports.createFairyDiagnostics
    const diagnostics = filename.endsWith('.cjs') ? api('test', sink) : api('test', { sink })
    for (let index = 0; index < 1000; index++) diagnostics.error('failure', new Error(`unique-${index}`))
    assert.equal(maximum, 256)
    assert.equal(observed.size, 256)
    assert.equal(diagnostics.error('failure', new Error('unique-999')), null)
    now += 60_001
    assert.ok(diagnostics.error('failure', new Error('unique-999')))
    assert.equal(observed.size, 1)
  }
})
