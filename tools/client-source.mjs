import { readFile } from 'node:fs/promises'
import ts from 'typescript'
/** 测试必须检查新实现，不能因为回退副本仍含旧代码而获得假阳性。 */
export async function readModernClient(url) {
  const source = await readFile(url, 'utf8')
  const begin = '// DSH_FAIRY_MODERN_BEGIN\n'
  const end = '// DSH_FAIRY_MODERN_END'
  const start = source.indexOf(begin)
  const finish = source.indexOf(end, start + begin.length)
  if (start < 0 || finish < 0) throw new Error(`missing modern client boundaries: ${url}`)
  return source.slice(start + begin.length, finish).replace(/\s*return module\.exports;\s*$/, '')
}

/** 用 AST 找函数，不把 bundle 格式、闭包缩进当作行为契约。 */
export function extractFunction(source, name) {
  const file = ts.createSourceFile('client.js', source, ts.ScriptTarget.Latest, true)
  let found
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name && !found) found = node.getText(file)
    if (!found) ts.forEachChild(node, visit)
  }
  visit(file)
  if (!found) throw new Error(`missing function: ${name}`)
  return found
}

export function functionTokens(source, name) {
  const file = ts.createSourceFile('function.js', extractFunction(source, name), ts.ScriptTarget.Latest, true)
  const tokens = []
  const visit = (node) => {
    const children = node.getChildren(file)
    if (!children.length) {
      if (node.kind !== ts.SyntaxKind.EndOfFileToken) tokens.push([node.kind, ts.isLiteralExpression(node) ? node.text : node.getText(file)])
    } else children.forEach(visit)
  }
  visit(file)
  return tokens
}
