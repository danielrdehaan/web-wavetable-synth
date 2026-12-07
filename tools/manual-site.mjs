// Builds the manual as a folder that can be served from any path of any site: the manual's page as the folder's
// index.html, with the engine, its worklet and worker, the fonts and manual.json beside it.
//
//   node tools/manual-site.mjs                         for /manuals/wavetable-synth/ (makethings.audio)
//   node tools/manual-site.mjs /some/other/path/       for another path (it must start and end with "/")
//
// Output: build/manual-site/. Copy its contents into the site's folder for that path. Needs web/engine.mjs
// (./build.sh wasm) and web/manual/manual.json (node tools/manual-build.mjs) built first. The site's own build
// (npm run build) is not touched: there the manual stays at /manual/.
import { existsSync, mkdirSync, renameSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import react from '@vitejs/plugin-react'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const base = process.argv[2] ?? '/manuals/wavetable-synth/'
if (!base.startsWith('/') || !base.endsWith('/')) { console.error('The path must start and end with "/".'); process.exit(1) }
for (const need of ['web/engine.mjs', 'web/manual/manual.json']) if (!existsSync(join(repo, need))) { console.error(`${need} isn't built.`); process.exit(1) }
const out = join(repo, 'build/manual-site')

await build({
  configFile: false,
  root: join(repo, 'app'),
  publicDir: join(repo, 'web'),
  base,
  plugins: [react()],
  logLevel: 'warn',
  build: { outDir: out, emptyOutDir: true, rollupOptions: { input: { manual: join(repo, 'app/manual/index.html') } } },
})

// The manual's page becomes the folder's own page, with its data beside it (the page asks for manual.json next
// to itself); what only the synth's own site needs is left out.
renameSync(join(out, 'manual/index.html'), join(out, 'index.html'))
renameSync(join(out, 'manual/manual.json'), join(out, 'manual.json'))
rmSync(join(out, 'manual'), { recursive: true, force: true })
for (const extra of ['demo.html', '_headers', 'engine-client.d.ts', 'engine-client.js']) rmSync(join(out, extra), { force: true })
mkdirSync(out, { recursive: true })
const { version } = JSON.parse(readFileSync(join(out, 'manual.json'), 'utf8'))
console.log(`manual ${version} for ${base} → build/manual-site/ (${readdirSync(out).join(', ')})`)
