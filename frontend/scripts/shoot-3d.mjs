#!/usr/bin/env node
// Takes pictures of the 3D exercises, so that whoever makes one can look at it.
//
//   node scripts/shoot-3d.mjs shots.json out/
//
// shots.json: [{ "name": "bottom", "lift": "0043", "u": 1, "view": [-1.57, 0, 220, 0, 85] },
//              { "name": "step-2", "lift": "0043", "step": 2 }]     also "w" and "h", default 640
// Uses Playwright from e2e/ (run `npm ci` there once). See docs/3d-exercises.md.

import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const [list, out] = process.argv.slice(2)
if (!list || !out) { console.error('Usage: node scripts/shoot-3d.mjs shots.json out/'); process.exit(1) }
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { chromium } = createRequire(join(root, '../e2e/package.json'))('playwright')
mkdirSync(out, { recursive: true })

const server = await createServer({ root, server: { port: 0 }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ deviceScaleFactor: 2 })
page.on('pageerror', e => { console.error('PAGE ERROR', e.message); process.exitCode = 1 })
await page.goto(server.resolvedUrls.local[0] + 'lab/')
await page.waitForFunction(() => window.lab?.ready)
for (const shot of JSON.parse(readFileSync(list, 'utf8'))) {
  await page.setViewportSize({ width: shot.w || 640, height: shot.h || 640 })
  await page.evaluate(s => window.lab.show(s), shot)
  await page.screenshot({ path: join(out, shot.name + '.png') })
}
await browser.close()
await server.close()
