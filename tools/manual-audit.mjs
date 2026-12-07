// The manual's walkthrough check, as a script for tools/cdp.mjs (headless Chromium): opens each page named in
// PAGES (slugs, comma separated; all pages if empty) and runs the page's own audit (Manual.tsx
// __synManualAudit), which has the on-screen cursor do every exercise and reports each step whose check passes
// before anything is done, each step whose check doesn't pass after the cursor did it, and each part the page
// names that can't be put on screen. Needs the dev server (npm run dev). Run it through tools/manual-check.mjs.
const BASE = process.env.MANUAL_URL ?? 'http://localhost:5291/manual/'

export default async function ({ evaluate, go, sleep }) {
  let slugs = (process.env.PAGES ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!slugs.length && !process.env.CONCEPTS) {
    const manual = await (await fetch(new URL('manual.json', BASE))).json()
    slugs = manual.pages.map((p) => p.slug)
  }
  let problems = 0
  for (const slug of slugs) {
    await go(`${BASE}?page=${slug}&mute`)
    const title = await evaluate(`return document.title`)
    const here = await evaluate(`return new URLSearchParams(location.search).get('page') + '|' + (document.querySelector('.syn-text h1')?.textContent ?? '')`)
    if (!here.split('|')[1]) { console.log(`${slug}: the page didn't open (${title})`); problems++; continue }
    for (let k = 0; k < 40 && !(await evaluate(`return typeof window.__synManualAudit === 'function'`)); k++) await sleep(100)
    const out = await evaluate(`return await window.__synManualAudit()`)
    const counts = await evaluate(`return document.querySelectorAll('.syn-ex').length + ' exercises, ' + new Set([...document.querySelectorAll('.syn-text [data-term]')].map((e) => e.dataset.term)).size + ' parts named'`)
    console.log(`${slug}: ${counts}, ${out.length} problem${out.length === 1 ? '' : 's'}`)
    for (const line of out) console.log('  ' + line)
    problems += out.length
  }
  // Concepts (CONCEPTS: keys, comma separated, or "all"): each is opened under the synth and its own exercises
  // and named parts are checked the same way.
  let keys = (process.env.CONCEPTS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  if (keys.includes('all')) keys = Object.keys((await (await fetch(new URL('manual.json', BASE))).json()).concepts ?? {})
  for (const key of keys) {
    await go(`${BASE}?concept=${key}&mute`)
    for (let k = 0; k < 40 && !(await evaluate(`return typeof window.__synManualAudit === 'function' && !!document.querySelector('.syn-text h1')`)); k++) await sleep(100)
    if (!(await evaluate(`return !!document.querySelector('.syn-concept h2')`))) { console.log(`concept ${key}: it didn't open`); problems++; continue }
    const out = await evaluate(`return await window.__synManualAudit('concept')`)
    const counts = await evaluate(`return document.querySelectorAll('.syn-concept .syn-ex').length + ' exercises, ' + new Set([...document.querySelectorAll('.syn-concept [data-term]')].map((e) => e.dataset.term)).size + ' parts named'`)
    console.log(`concept ${key}: ${counts}, ${out.length} problem${out.length === 1 ? '' : 's'}`)
    for (const line of out) console.log('  ' + line)
    problems += out.length
  }
  console.log(problems ? `${problems} problem${problems === 1 ? '' : 's'} in all` : 'All walkthroughs pass.')
}
