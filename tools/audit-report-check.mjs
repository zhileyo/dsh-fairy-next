import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(fileURLToPath(import.meta.url), '../..')
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined), headless: true })
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.on('pageerror', (error) => errors.push(String(error)))
  await page.goto(pathToFileURL(path.join(root, 'audit/fixes.html')).href)
  assert.equal(await page.locator('.issue').count(), 79)
  await page.getByLabel('搜索问题编号、描述或文件').fill('F030')
  assert.equal(await page.locator('.issue:not([hidden])').count(), 1)
  await page.getByRole('button', { name: '展开当前结果' }).click()
  assert.equal(await page.locator('#F030').getAttribute('open'), '')
  await page.getByLabel('搜索问题编号、描述或文件').fill('')
  await page.getByLabel('筛选类型').selectOption('risk')
  assert.equal(await page.locator('.issue:not([hidden])').count(), 12)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '手机宽度横向溢出')
  assert.deepEqual(errors, [])
  await page.screenshot({ path: path.join(root, 'audit/browser/report-mobile.png'), fullPage: true })
  const ledger = JSON.parse(await readFile(path.join(root, 'audit/fixes.json'), 'utf8'))
  for (const item of [...ledger.issues, ...ledger.risks]) for (const filename of item.files) await readFile(path.join(root, filename))
  await writeFile(path.join(root, 'audit/report-verification.json'), JSON.stringify({ recordedAt: new Date().toISOString(), issueCount: 79, search: 'passed', riskFilterCount: 12, expand: 'passed', mobileOverflow: false, sourceLinks: 'all-exist', errors }, null, 2) + '\n')
  console.log('PASS 修复报告：79条、搜索、展开、风险筛选、手机宽度与文件链接')
} finally { await browser.close() }
