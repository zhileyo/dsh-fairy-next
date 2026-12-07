import ts from 'typescript'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { readModernClient } from './client-source.mjs'

const baseline = new URL('../docs/refactor/baseline/', import.meta.url)
const exceptions = JSON.parse(await readFile(new URL('../audit/literal-exceptions.json', import.meta.url), 'utf8'))
const digest = (text) => createHash('sha256').update(text).digest('hex')
const names = ['startup', 'balance', 'dock', 'visual', 'speech'].map((name) => `dsh-fairy-${name}`)
const allowedOmissions = {
  'dsh-fairy-dock': new Set(['default']),
  // 前两项是 CJS 包装；后四项仅属于没有调用点且仍保留在 TS 源码的 helper。
  'dsh-fairy-visual': new Set(['default', '__esModule', 'zh', 'en', 'lang', 'sessionItem']),
}
function literals(source) {
  const file = ts.createSourceFile('client.js', source, ts.ScriptTarget.Latest, true)
  const values = new Map()
  const visit = (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || node.kind === ts.SyntaxKind.TemplateHead || node.kind === ts.SyntaxKind.TemplateMiddle || node.kind === ts.SyntaxKind.TemplateTail) {
      values.set(node.text, node.kind)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return values
}
const result = { scope: '所有静态 CSS/SVG 与原有文案、属性、路由字符串；不是完整 UI 验收', packages: [] }
let failed = false
for (const name of names) {
  const old = literals(await readFile(new URL(`${name}.js`, baseline), 'utf8'))
  const modern = literals(await readModernClient(new URL(`../packages/${name}/lib/client.js`, import.meta.url)))
  const missing = [...old.keys()].filter((text) => !modern.has(text))
  const modernHashes = new Set([...modern.keys()].map(digest))
  const accepted = (text) => {
    const rule = exceptions[name]?.[digest(text)]
    return rule?.reason && (!rule.replacement || modernHashes.has(rule.replacement))
  }
  const assets = [...old.keys()].filter((text) => text.length > 100 && /<svg|<g[ >]|[{}].*|@media/s.test(text))
  const changedAssets = assets.filter((text) => !modern.has(text) && !accepted(text))
  const missingContent = missing.filter((text) => !allowedOmissions[name]?.has(text) && !accepted(text))
  failed ||= changedAssets.length > 0 || missingContent.length > 0
  result.packages.push({
    name, originalLiteralCount: old.size, modernLiteralCount: modern.size,
    assetCount: assets.length, changedAssetCount: changedAssets.length,
    assetSha256: createHash('sha256').update(assets.sort().join('\0')).digest('hex'),
    missing: missing.map((text) => text.slice(0, 160)),
    intentionalChanges: missing.filter(accepted).map((text) => ({ sha256: digest(text), ...exceptions[name][digest(text)] })),
    unexplained: missingContent.map((text) => ({ sha256: digest(text), preview: text.slice(0, 160) })),
  })
}
await writeFile(new URL('../docs/refactor/literals.json', import.meta.url), JSON.stringify(result, null, 2) + '\n')
for (const pkg of result.packages) console.log(`${pkg.name}: ${pkg.assetCount} static assets, ${pkg.changedAssetCount} changed, ${pkg.missing.length} omitted literals`)
if (failed) process.exitCode = 1
