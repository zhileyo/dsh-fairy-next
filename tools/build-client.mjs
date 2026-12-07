/**
 * 从五包 TypeScript/React 源码生成 DSH classic module-loader 客户端。
 *
 * The official 0.2.1 loader consumes classic scripts whose only job is to register
 * a lazy CommonJS factory:
 *
 *   window.__ModuleLoader__.load({ id, factory: (require) => { ...; return module.exports } })
 *
 * Only the platform module table may be required synchronously at runtime; every
 * other import is inlined here. Rollup is used instead of esbuild because it runs
 * fully in-process (no child process, so it also works under the Windows file
 * sandbox). See docs/official-api-notes.md.
 */
import { access, readdir, readFile, mkdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import commonjs from '@rollup/plugin-commonjs'
import { nodeResolve } from '@rollup/plugin-node-resolve'
import { rollup } from 'rollup'
import ts from 'typescript'
import { createHash } from 'node:crypto'

/** 对照 0.2.2-rc.5 桌面 dsh-web-frontend 的平台模块表，保持同步依赖边界。 */
export const PLATFORM_MODULES = Object.freeze([
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  'zod',
  '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
])

const ENTRIES = ['src/client/entry.ts', 'src/client/entry.tsx', 'src/client/index.tsx', 'src/client/index.ts', 'src/client/entry.js', 'src/client/index.js']

/** 优先选择 TypeScript 入口，兼容未迁移工具使用的旧 JS 入口。 */
const pickEntry = async (pkgDir) => {
  for (const candidate of ENTRIES) {
    const file = path.join(pkgDir, candidate)
    try {
      await access(file)
      return file
    } catch {
      // try the next candidate
    }
  }
  throw new Error(`${pkgDir}: missing client entry (${ENTRIES.join(', ')})`)
}

const typescript = () => ({
  name: 'fairy-typescript',
  transform(source, id) {
    if (!/\.tsx?$/.test(id)) return null
    return {
      code: ts.transpileModule(source, {
        fileName: id,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
      }).outputText,
      map: null,
    }
  },
})

export async function buildClient(pkgDir) {
  const pkg = JSON.parse(await readFile(path.join(pkgDir, 'package.json'), 'utf8'))
  const clientManifest = pkg.dsh?.client
  if (!clientManifest || typeof clientManifest !== 'object') {
    throw new Error(`${pkg.name}: package.json is missing "dsh.client"`)
  }

  const entry = await pickEntry(pkgDir)
  const externals = [...new Set([...PLATFORM_MODULES, ...(clientManifest.external ?? [])])]
  const warnings = []

  const bundle = await rollup({
    input: entry,
    external: (id) => externals.includes(id),
    plugins: [
      typescript(),
      nodeResolve({ browser: true, extensions: ['.mjs', '.js', '.json', '.node', '.ts', '.tsx'], exportConditions: ['browser', 'import', 'default'], preferBuiltins: false }),
      commonjs({ transformMixedEsModules: true }),
    ],
    onwarn: (warning) => {
      if (warning.code === 'CIRCULAR_DEPENDENCY' || warning.code === 'THIS_IS_UNDEFINED') return
      warnings.push(`${warning.code}: ${warning.message}`)
    },
  })

  const { output } = await bundle.generate({
    format: 'cjs',
    exports: 'named',
    inlineDynamicImports: true,
    generatedCode: 'es2015',
    freeze: false,
  })
  await bundle.close()

  const code = output.filter((chunk) => chunk.type === 'chunk').map((chunk) => chunk.code).join('\n')
  // 在执行工厂前选择实现，旧实现与新实现不会同时注册 UI 或启动业务副作用。
  // 基线校验使回退路径不可被无意覆盖。开关只在重新加载客户端时生效。
  const baselineDir = path.resolve(fileURLToPath(import.meta.url), '../../docs/refactor/baseline')
  const manifest = JSON.parse(await readFile(path.join(baselineDir, 'manifest.json'), 'utf8'))
  const legacy = await readFile(path.join(baselineDir, `${pkg.name}.js`), 'utf8')
  if (createHash('sha256').update(legacy).digest('hex') !== manifest.packages[pkg.name]) {
    throw new Error(`${pkg.name}: legacy baseline hash mismatch`)
  }
  const match = legacy.match(/factory:\s*(\([^)]*\)\s*=>\s*\{[\s\S]*\})\s*,?\s*\}\);?\s*$/)
  if (!match) throw new Error(`${pkg.name}: invalid legacy factory`)
  const wrapped =
    'window.__ModuleLoader__.load({\n' +
    `\tid: ${JSON.stringify(pkg.name)},\n` +
    '\tfactory: (require) => {\n' +
    '\t\tlet legacy = false;\n' +
    `\t\ttry { const selection = JSON.parse(globalThis.localStorage?.getItem('dsh.fairy.frontend') || '{}'); legacy = (selection[${JSON.stringify(pkg.name)}] || selection.default) === 'legacy'; } catch {}\n` +
    `\t\tif (legacy) return (${match[1]})(require);\n` +
    '// DSH_FAIRY_MODERN_BEGIN\n' +
    '\t\tvar module = { exports: {} };\n' +
    '\t\tvar exports = module.exports;\n' +
    `${code}\n` +
    '\t\treturn module.exports;\n' +
    '// DSH_FAIRY_MODERN_END\n' +
    '\t}\n' +
    '});\n'

  const outDir = path.join(pkgDir, 'lib')
  await mkdir(outDir, { recursive: true })
  const outfile = path.join(outDir, 'client.js')
  const tmp = path.join(outDir, 'client.tmp.js')
  await writeFile(tmp, wrapped, 'utf8')
  await rename(tmp, outfile)

  // Host half: plain ESM, copied verbatim (it is already valid Node ESM). Sibling
  // host modules (src/*.js other than the entry) are copied too, because the host
  // entry imports them with a relative specifier that must resolve inside `lib/`.
  let hostBytes = 0
  try {
    const hostSource = await readFile(path.join(pkgDir, 'src', 'index.js'), 'utf8')
    await writeFile(path.join(outDir, 'index.js'), hostSource, 'utf8')
    hostBytes = Buffer.byteLength(hostSource, 'utf8')
    const srcDir = path.join(pkgDir, 'src')
    for (const dirEntry of await readdir(srcDir, { withFileTypes: true })) {
      if (!dirEntry.isFile() || !dirEntry.name.endsWith('.js') || dirEntry.name === 'index.js') continue
      const source = await readFile(path.join(srcDir, dirEntry.name), 'utf8')
      await writeFile(path.join(outDir, dirEntry.name), source, 'utf8')
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }

  return { name: pkg.name, entry, outfile, bytes: Buffer.byteLength(wrapped, 'utf8'), hostBytes, warnings }
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  const result = await buildClient(path.resolve(process.argv[2] ?? process.cwd()))
  for (const warning of result.warnings) console.warn(`warn ${warning}`)
  console.log(`built ${result.name} -> ${path.relative(process.cwd(), result.outfile)} (${result.bytes} bytes)`)
}
