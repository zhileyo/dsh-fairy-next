import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
try {
  const page = await browser.newPage()
  const inputs = []
  for (const file of process.argv.slice(2)) inputs.push((await readFile(file)).toString('base64'))
  const result = await page.evaluate(async (inputs) => {
    const pixels = []
    for (const input of inputs) {
      const image = new Image()
      image.src = `data:image/png;base64,${input}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      pixels.push({ width: image.width, height: image.height, data: context.getImageData(0, 0, image.width, image.height).data })
    }
    const [a, b] = pixels
    if (a.width !== b.width || a.height !== b.height) return { dimensions: [[a.width, a.height], [b.width, b.height]] }
    let count = 0
    const samples = []
    let left = a.width, top = a.height, right = 0, bottom = 0
    for (let offset = 0; offset < a.data.length; offset += 4) {
      if (a.data.slice(offset, offset + 4).every((value, index) => value === b.data[offset + index])) continue
      count++
      const x = offset / 4 % a.width
      const y = Math.floor(offset / 4 / a.width)
      if (samples.length < 20) samples.push({ x, y, a: Array.from(a.data.slice(offset, offset + 4)), b: Array.from(b.data.slice(offset, offset + 4)) })
      left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y)
    }
    return { count, bounds: { left, top, right, bottom }, samples }
  }, inputs)
  console.log(JSON.stringify(result))
} finally { await browser.close() }
