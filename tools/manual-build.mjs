// Builds the manual: reads its pages (Markdown, one file per page; app/src/manual/format.ts is their format)
// and writes web/manual/manual.json, which the manual's page (/manual/) loads.
//
//   node tools/manual-build.mjs            build, printing what the lint finds (a page that can't be read is left out, and said)
//   node tools/manual-build.mjs --check    lint only (exit code 1 if anything is wrong)
//
// The pages live outside this repo, in the vault: MANUAL_SRC, else
// ~/Documents/DRD_Vault/Projects/StemShare/Knowledge-Base/Wavetable Synth Manual. Files whose name starts with
// "Manual" (the authoring guide) or "_" are not pages. A file with a syn-concept block is a concept, wherever it is. The lint checks the pages against the synth itself (its
// controls and their ranges, its modulation sources), which is why this loads the app's own modules through Vite.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..')
const src = process.env.MANUAL_SRC ?? join(homedir(), 'Documents/DRD_Vault/Projects/StemShare/Knowledge-Base/Wavetable Synth Manual')
const out = join(repo, 'web/manual/manual.json')
const checkOnly = process.argv.includes('--check')

function pagesIn(dir) {
  const found = []
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) { if (!name.startsWith('.') && !name.startsWith('_')) found.push(...pagesIn(path)); continue }
    if (!name.endsWith('.md') || name.startsWith('Manual') || name.startsWith('_')) continue
    found.push(path)
  }
  return found
}

const server = await createServer({ root: join(repo, 'app'), configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } })
let failed = false
try {
  const format = await server.ssrLoadModule('/src/manual/format.ts')
  const checks = await server.ssrLoadModule('/src/manual/checks.ts')
  const params = await server.ssrLoadModule('/src/sim/vital/params.ts')

  const pages = [], concepts = []
  let unread = 0
  for (const path of pagesIn(src)) {
    const where = relative(src, path)
    try {
      const text = readFileSync(path, 'utf8')
      if (format.isConcept(text)) concepts.push(format.parseConcept(text, where)); else pages.push(format.parsePage(text, where))
    } catch (e) { console.error(`LEFT OUT: ${String(e instanceof Error ? e.message : e)}`); unread++ }
  }
  if (!pages.length) { console.error(`No pages found in ${src}`); failed = true }
  if (!failed) {
    const { MANUAL_VERSION } = await server.ssrLoadModule('/src/manual/version.ts')
    const manual = { version: MANUAL_VERSION, ...format.buildManual(pages, concepts) }
    const keys = new Map()
    for (const c of concepts) { if (keys.has(c.key)) console.error(`concept ${c.key}: two files have this key`); keys.set(c.key, true) }
    const init = params.initValues()
    const range = (id) => { const d = params.PARAMS[id]; return d ? d.max - d.min : 1 }
    const problems = format.lintManual(manual, {
      params: Object.fromEntries(Object.entries(params.PARAMS).map(([id, d]) => [id, { min: d.min, max: d.max }])),
      sources: params.SOURCES.map((s) => s.id),
      modulatable: params.modulatable,
      passesAtStart: (turn, step) => checks.checkPasses(step.check, checks.startState(turn.start, init, range), new Map()),
    })
    for (const p of problems) console.error(p)
    const turns = manual.pages.reduce((n, p) => n + p.sections.reduce((m, s) => m + s.segments.filter((g) => 'turn' in g).length, 0), 0)
      + concepts.reduce((n, c) => n + c.segments.filter((g) => 'turn' in g).length, 0)
    console.log(`manual ${MANUAL_VERSION}: ${manual.pages.length} pages, ${concepts.length} concepts, ${Object.keys(manual.points).length} points, ${turns} exercises, ${problems.length} problem${problems.length === 1 ? '' : 's'}`)
    if (checkOnly) failed = problems.length > 0 || unread > 0
    else {
      mkdirSync(dirname(out), { recursive: true })
      writeFileSync(out, JSON.stringify(manual))
      console.log(`wrote ${relative(repo, out)}`)
    }
  }
} finally {
  await server.close()
}
process.exit(failed ? 1 : 0)
