# The manual

`/manual/` is the synth's user manual: the real synth (the same window as `/`, played by the engine) stays
docked beside a page of text. Code: `app/src/manual/`. It is a second page of the same build
(`app/manual/index.html`), so it ships with the synth and under the same licence.

What a reader gets:

- **Names that point.** A part's name in the text rings that part on the synth while it is pointed at. A click
  on the name brings the part on screen first when it is on another page tab, or opens the menu it is in.
- **What's this?** Point at any part of the synth to see what it is; click to go to where the manual explains it.
- **Your turn.** An exercise's steps tick as the reader does them ("Try it yourself" first puts the synth at
  the exercise's start), or an on-screen cursor does the same steps on the real synth ("Watch it done").
- **Concepts.** The pages are written for someone learning synthesis for the first time, and don't stop to
  teach its ideas. A dotted word is an idea ("oscillator", "cutoff", "envelope"): a click opens its explanation
  under the synth, beside the page, with a way back, a list of all concepts and related ones. A concept shows
  more than it tells: figures the reader can drag (`figures.ts`, `Figure.tsx`), and a "Your turn" on the synth.
- **Play.** Holds a note or loops a short phrase, so a control can be heard while it is moved. The notes are
  scheduled on the audio clock and played by the audio thread (the worklet's timed messages), so the rhythm
  holds while the page is busy.
- **Full window.** The synth over the whole page.

## Pages

Pages are Markdown, one file per page, with fenced JSON blocks (`syn-page`, `syn-points`, `syn-turn`,
`syn-fig`) and three kinds of link (`syn:<key>`, `page:<slug>#<section>`, `concept:<key>`). A concept is a file
of its own with a `syn-concept` block (the `Concepts/` folder). `app/src/manual/format.ts` defines
the format and its lint; the writer's guide is "Manual — Authoring guide.md" beside the pages.

The pages are kept outside this repo (in the vault: `MANUAL_SRC`, else
`~/Documents/DRD_Vault/Projects/StemShare/Knowledge-Base/Wavetable Synth Manual`). What the site serves is the
built `web/manual/manual.json`, which is committed.

```bash
node tools/manual-build.mjs            # pages → web/manual/manual.json, and the lint's problems
node tools/manual-build.mjs --check    # lint only
node tools/manual-check.mjs            # build, then walk every exercise in headless Chromium (needs npm run dev)
node tools/manual-check.mjs filters    # ... only these pages
node tools/manual-check.mjs concepts   # ... every concept (or concept:<key>)
node tools/manual-site.mjs             # the manual as a folder for /manuals/wavetable-synth/ → build/manual-site/
```

The lint checks pages against the synth itself (control ids and ranges from `params.ts`, modulation sources,
whether a step's check already passes at the exercise's start). The walkthrough check runs the page's own audit
(`__synManualAudit()` in the console does the same in a visible browser): the cursor does every exercise, and it
reports each step whose check doesn't pass after its act and each named part that can't be put on screen.

To update the manual: edit the pages, run `node tools/manual-check.mjs`, commit `web/manual/manual.json`.

## Versions and publishing

The manual has its own version (`app/src/manual/version.ts`), shown beside its name and stamped into
`manual.json`; `docs/manual-changelog.md` lists the releases, each tagged `manual-v<version>`.

It is published at `https://makethings.audio/manuals/wavetable-synth/`, as a folder of the website's repo
(`makethings-audio-website`, which deploys itself when its `main` changes). To release: raise the version and add
its changelog entry, run `node tools/manual-check.mjs`, then `node tools/manual-site.mjs`, replace the website
repo's `manuals/wavetable-synth/` with the contents of `build/manual-site/` on a branch, and merge it. The folder
holds the engine too, so the page there needs nothing from the synth's own site. The synth's own build
(`npm run build`) still has the manual at `/manual/`.

## How the page reaches into the synth

- A **point** is a control by its parameter id (`[data-param]`), a modulation source (`[data-src]`), a key
  (`[data-note]`), or a CSS selector and/or text. `points.ts` resolves one to its element.
- A point may carry `show` (interface state that brings it on screen: the EFFECTS page, LFO 3's tab) and `open`
  (the press that opens the menu it is in). For most controls `show` is read from the parameter id
  (`inferShow` in `Manual.tsx`).
- **Checks** read the store: control values in the engine's units, routings, interface state, held notes, and
  whether a part is showing (`checks.ts`).
- **Acts** are real presses on the synth's own elements where a press does the job (clicks, right-clicks, menu
  picks, an Alt-click then typing). A dragged value, a routing and its depth are written through the store a
  little at a time while the cursor stays on the control.
