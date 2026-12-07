// Builds the manual, then walks its exercises in headless Chromium:
//   node tools/manual-check.mjs               every page
//   node tools/manual-check.mjs filters lfos  only those pages (slugs)
//   node tools/manual-check.mjs concept:oscillator concept:waveform   only those concepts
//   node tools/manual-check.mjs concepts      every concept
// Needs the dev server on port 5291 (npm run dev). See tools/manual-build.mjs and tools/manual-audit.mjs.
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
try { await fetch('http://localhost:5291/manual/') } catch { console.error('The dev server is not running on port 5291 (npm run dev).'); process.exit(1) }
const build = spawnSync(process.execPath, [join(here, 'manual-build.mjs')], { stdio: 'inherit' })
if (build.status !== 0) process.exit(build.status ?? 1)
const args = process.argv.slice(2)
const wanted = args.filter((a) => a.startsWith('concept:')).map((a) => a.slice(8))
const pages = args.filter((a) => !a.startsWith('concept:') && a !== 'concepts')
const CONCEPTS = args.includes('concepts') || !args.length ? 'all' : wanted.join(',')
const env = { ...process.env, PAGES: pages.join(','), CONCEPTS, CDP_PORT: process.env.CDP_PORT ?? String(9400 + (process.pid % 500)) }
const audit = spawnSync(process.execPath, [join(here, 'cdp.mjs'), join(here, 'manual-audit.mjs')], { stdio: 'inherit', env })
process.exit(audit.status ?? 1)
