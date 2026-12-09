# Robin's marker pointers and doodles: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw ring, box, arrow and line as hand-drawn marker strokes, and let the robin draw doodles and sketches that clear when its speech ends.

**Architecture:** A pure module `src/renderer/marker.ts` turns a `Shape` into SVG path strings with the Rough.js generator (seeded, local coordinates, no DOM). `annotations.ts` puts those paths in the overlay. Two new tags (`DOODLE`, `SKETCH`) resolve to one new shape kind, `doodle`, that holds polylines in a 0..100 box.

**Tech Stack:** TypeScript, Electron + electron-vite, Vitest (node), Rough.js 4.6.6 (MIT).

**Spec:** `docs/superpowers/specs/2026-12-09-robin-marker-and-doodles-design.md`

## Global Constraints

- Work on a new branch `feat/robin-marker-doodles` from `main`. Not on `fix/hotkey-toggle-texts`.
- One new dependency only: `roughjs@^4.6.6`. Import it as `import rough from 'roughjs'`.
- All marks stay pen blue (`--pen`). Labels: Kalam 700 on white, contrast 4.5:1 or more (ADR 0006).
- Halo: paper, 9 px, opacity 0.9. Pen stroke: 4 px. Round caps and joins.
- Draw-on: about 700 ms. Under `prefers-reduced-motion: reduce`, no draw-on.
- `DOODLE` size clamps to 24..400 screenshot px. `SKETCH`: 8 strokes at most, 48 points in each stroke, values clamped to 0..100, tag limit 1200 characters.
- A doodle or a sketch clears about 1.5 s after the speech of its answer ends: done, error or abort.
- `src/shared/*` keeps no Electron imports.
- Text and comments in ASD-STE100. No Claude attribution in commits.
- Before each code commit, run `/repo-history` (user rule).

## Review Focus

1. A pinned shape moves: its wobble must stay the same. Task 1 pins it (`same wobble after a move`).
2. A model sends a broken `SKETCH` (NaN, a negative value, too many points, a value over 100): the tag drops or clamps, and it never throws. Task 5 pins it.
3. The speech ends with an error or an abort: the doodles must still clear. Task 6 pins it.
4. A user with reduced motion: the shapes show at once. Task 2 pins it.
5. A doodle at the edge of the screen: it stays inside the screen. Task 5 pins it.

---

### Task 1: Marker paths (pure module)

**Goal:** A tested function that gives hand-drawn SVG paths for ring, box, arrow and line.

**Files:**

- Modify: `package.json`, `package-lock.json` (`npm i roughjs@^4.6.6`)
- Create: `src/renderer/marker.ts`
- Test: `test/marker.test.ts`

**Interfaces:**

- Produces: `export interface MarkerPaths { tx: number; ty: number; paths: string[] }`
- Produces: `export function markerPaths(shape: Shape, seed: number): MarkerPaths`. The paths use coordinates local to `(tx, ty)`. The renderer applies `translate(tx, ty)`.
- Produces: `export function labelAnchor(shape: Shape): { x: number; y: number; align: 'center' | 'start' | 'end' }`
- Rough.js options: `{ seed, roughness: 1.1, bowing: 1.2, disableMultiStroke: true, preserveVertices: false }`.
- Forms: ring = `ellipse(0, 0, 56, 56)`; box = `rectangle`; line = `line`; arrow = `curve` through tail, a bowed middle point and tip, plus a head of two arms (16 px, ±28°).

- [ ] **Step 1: Write the failing tests** in `test/marker.test.ts`:
  - `same seed gives the same paths`: `markerPaths(ring, 7)` deep-equals a second call.
  - `another seed gives other paths`: seeds 7 and 8 give a different `paths[0]`.
  - `same wobble after a move`: ring at `(100,100)` and ring at `(300,50)` with seed 7 have equal `paths`, and `tx,ty` differ.
  - `arrow has a shaft and a head`: `paths.length === 2`.
  - `arrow label sits at the tail`: `labelAnchor(arrow from (200,394) to (368,362))` gives `x: 200, y: 394` and `align: 'end'`.
  - `ring and box labels sit below`: the anchor `y` is greater than the bottom of the shape.
- [ ] **Step 2: Run** `npx vitest run test/marker.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Install Rough.js and write `marker.ts`** with the signatures above. Use `rough.generator()` and `toPaths(drawable).map(p => p.d)`.
- [ ] **Step 4: Run** `npx vitest run test/marker.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add seeded hand-drawn marker paths for the overlay shapes`.

### Task 2: Marker restyle in the overlay

**Goal:** The overlay draws the Task 1 paths with the halo, the draw-on and the Kalam notes. The arrow label moves to the tail.

**Files:**

- Modify: `src/renderer/annotations.ts` (`draw()` and `placeLabel()`)
- Modify: `src/renderer/overlay.css` (the annotation rules)
- Modify: `src/renderer/index.html` (remove the `#ann-head` marker)
- Test: `test/overlay-style.test.ts`

**Interfaces:**

- Consumes: `markerPaths`, `labelAnchor` (Task 1). The seed is `item.id`.
- `draw()` puts all halo paths first, then all pen paths, in a `<g transform="translate(tx ty)">`. Each path gets `pathLength="1"` and the class `halo` or `main`.
- Path `i` (and its halo) gets `animation-delay: i * 150ms`, so an arrow head draws after its shaft and doodle strokes draw one after another.
- `placeLabel()` uses `labelAnchor()`. Keep the current clamp to the window and the fallback to above.

- [ ] **Step 1: Change the tests** in `describe('overlay pen marks')`:
  - Replace `dashes only the box (10 8)` with `draws no dashed marks`: no `stroke-dasharray: 10 8` in the annotation rules.
  - `keeps the light halo under each mark`: halo `stroke-width: 9` and `stroke-opacity: 0.9`.
  - Add `draws the marks on with a dash animation`: `.ann-layer .main` and `.halo` have an `animation` that changes `stroke-dashoffset`.
  - Add `shows the marks at once for reduced motion`: a `@media (prefers-reduced-motion: reduce)` rule sets `animation: none` on the marks.
  - Add `writes the labels in Kalam`: `.ann-label` uses `var(--font-note)`, `color: var(--pen)`, `background: var(--paper)`.
  - Keep `uses no raw colour in the restyled rules`.
- [ ] **Step 2: Run** `npx vitest run test/overlay-style.test.ts`. Expected: FAIL on the new tests.
- [ ] **Step 3: Change `annotations.ts`, `overlay.css` and `index.html`** as above. The label rotates -2°.
- [ ] **Step 4: Run** `npx vitest run test/overlay-style.test.ts test/marker.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Look at it.** Run the app's self-shot (`runSelfShot` in `src/main/selfshot.ts`) and look at the screenshot. Compare it with the "2 · Robin's marker" artboard of the canvas.
- [ ] **Step 6: Commit** `feat: draw the overlay shapes as robin's hand-drawn marker`.

### Task 3: The doodle set

**Goal:** 12 built-in doodles as polylines in a 0..100 box.

**Files:**

- Create: `src/shared/doodles.ts`
- Test: `test/doodles.test.ts`

**Interfaces:**

- Produces: `export const DOODLE_NAMES = ['star','heart','apple','sun','cloud','smiley','check','cross','question','exclamation','lightbulb','sparkle'] as const`
- Produces: `export type DoodleName = (typeof DOODLE_NAMES)[number]`
- Produces: `export type Strokes = [number, number][][]` (each stroke is a list of points)
- Produces: `export const DOODLES: Record<DoodleName, Strokes>`
- Produces: `export function isDoodleName(s: string): s is DoodleName` (case-insensitive input is lowered by the caller)

- [ ] **Step 1: Write the failing tests:**
  - `has a doodle for each name`: each `DOODLE_NAMES` entry has a key in `DOODLES`.
  - `keeps each point inside 0..100`.
  - `keeps each doodle inside the sketch limits`: 8 strokes at most, 48 points at most in each stroke, 2 points at least in each stroke.
  - `knows the doodle names`: `isDoodleName('apple')` is true, `isDoodleName('dragon')` is false.
- [ ] **Step 2: Run** `npx vitest run test/doodles.test.ts`. Expected: FAIL.
- [ ] **Step 3: Write `doodles.ts`.** Draw each doodle by hand as a few strokes. The apple has a body, a stem and a leaf.
- [ ] **Step 4: Run** `npx vitest run test/doodles.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the built-in doodle set`.

### Task 4: The doodle shape

**Goal:** A new `Shape` kind that the pins and the marker paths know.

**Files:**

- Modify: `src/shared/annotations.ts` (the `Shape` type only)
- Modify: `src/shared/pins.ts` (`anchorPoint`: the centre of the box)
- Modify: `src/renderer/marker.ts` (a `doodle` case)
- Test: `test/marker.test.ts`

**Interfaces:**

- Produces: `Shape` gains `{ kind: 'doodle'; x: number; y: number; w: number; h: number; strokes: Strokes }`. `x,y` is the top-left corner, in overlay px.
- `markerPaths` for a doodle: one Rough.js `curve` for each stroke, scaled from 0..100 to `w`×`h`. `labelAnchor` for a doodle: below the box, `align: 'center'`.

- [ ] **Step 1: Write the failing tests** in `test/marker.test.ts`:
  - `draws one path for each doodle stroke`: the `star` from `DOODLES` gives `paths.length === DOODLES.star.length`.
  - `doodle label sits below the box`.
- [ ] **Step 2: Run** `npx vitest run test/marker.test.ts`. Expected: FAIL.
- [ ] **Step 3: Add the kind and the two cases.**
- [ ] **Step 4: Run** `npx vitest run test/marker.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the doodle shape kind`.

### Task 5: DOODLE and SKETCH tags

**Goal:** The parser reads both tags, and `resolveTag` maps them to a `doodle` shape.

**Files:**

- Modify: `src/shared/tags.ts` (`Tag`, `NAMES`, `maxChars`, `parseTag`)
- Modify: `src/shared/annotations.ts` (`resolveTag`)
- Test: `test/tags.test.ts`, `test/annotations.test.ts`

**Interfaces:**

- Consumes: `isDoodleName`, `DOODLES`, `Strokes` (Task 3).
- Produces: `Tag` gains `{ kind: 'doodle'; x: number; y: number; w: number; h: number; strokes: Strokes; label: string | null; screen: number | null }`. A `DOODLE` tag gives `x = cx - size/2`, `y = cy - size/2`, `w = h = size`.
- `SKETCH` grammar: `[SKETCH:x,y,w,h:x y x y ...;x y ...:label:screenN]`. `maxChars('SKETCH') === 1200`.
- `resolveTag` maps the box as it maps a `BOX` (both corners, positive, at least 8 px), and keeps the strokes.

- [ ] **Step 1: Write the failing tests** in `test/tags.test.ts`:
  - `parses a doodle by name`: `[DOODLE:apple:100,100,80:An apple]` gives `x: 60, y: 60, w: 80, h: 80` and the `apple` strokes.
  - `clamps the doodle size to 24..400`.
  - `drops a doodle with an unknown name`.
  - `parses a sketch`: two strokes, the label and `screen2`.
  - `clamps sketch values to 0..100`.
  - `drops a sketch with a bad number` (`NaN`, `1e3`, an empty stroke, a stroke with one point).
  - `drops a sketch with too many strokes or points`.
  - `keeps a sketch up to 1200 characters and drops a longer one`, through `TagStream`.
- [ ] **Step 2: Write the failing tests** in `test/annotations.test.ts`:
  - `maps a doodle box with scale and downscale`.
  - `keeps a doodle at the edge inside the screen`.
  - `does not fly to a doodle`: `fly` is false.
- [ ] **Step 3: Run** `npx vitest run test/tags.test.ts test/annotations.test.ts`. Expected: FAIL.
- [ ] **Step 4: Change `tags.ts` and `resolveTag`.**
- [ ] **Step 5: Run** the same command and `npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: parse DOODLE and SKETCH tags`.

### Task 6: Doodles clear when the speech ends

**Goal:** A doodle stays while the robin speaks, and it clears about 1.5 s after the speech ends, in each end state.

**Files:**

- Modify: `src/shared/annotations.ts` (a helper and a constant)
- Modify: `src/main/loop.ts` (`runTags` and the end of the speech near `await session.done`, plus the `catch` path)
- Test: `test/annotations.test.ts`

**Interfaces:**

- Produces: `export const DOODLE_GRACE_MS = 1500`
- Produces: `export function speechTiedIds(items: AnnotationItem[]): number[]`: the ids of the `doodle` items.
- `runTags`: a `doodle` item gets `holdMs: null` and no `track()` in answer mode. In step mode it acts as the other shapes do.
- After the speech ends (done, error or abort that is not a user cancel), the loop calls `sendAnnotationDrops(speechTiedIds(items))` after `DOODLE_GRACE_MS`. A user cancel already clears all shapes in `cancelCurrent`.

- [ ] **Step 1: Write the failing tests:**
  - `lists only the doodle ids for the speech end`.
  - `lists no ids when the answer has no doodle`.
- [ ] **Step 2: Run** `npx vitest run test/annotations.test.ts`. Expected: FAIL.
- [ ] **Step 3: Add the helper, then wire `loop.ts`.** Put the drop in a `finally` (or in both the done and the `catch` paths), so an error also clears the doodles.
- [ ] **Step 4: Run** `npx vitest run test/annotations.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Check by hand** with `npm run dev`: ask "draw me an apple". The apple draws on, stays while the robin speaks, and clears about 1.5 s after.
- [ ] **Step 6: Commit** `feat: clear doodles when the robin stops speaking`.

### Task 7: Prompt, docs and ADR

**Goal:** The model knows the two tags and their rules, and the decisions have an ADR.

**Files:**

- Modify: `src/main/prompt.ts` (the tag list near the `ARROW`, `BOX` and `LINE` lines)
- Modify: `docs/annotation-tags.md` (two table rows and the lifetime rule)
- Create: `docs/adr/0012-hand-drawn-marker-and-doodles-clear-with-speech.md`

**Interfaces:**

- Prompt rules (copy from the spec): doodle to explain an idea or when the user asks for a drawing; no more than 2 doodles or sketches in one answer; never put a doodle on the control that the user must click; prefer `DOODLE` over `SKETCH`. List the 12 names.
- ADR: copy the format of ADR 0011. Before you take 0012, check that no open pull request uses it (`gh pr list --state open`).

- [ ] **Step 1: Change the prompt and the docs, and write the ADR.**
- [ ] **Step 2: Run** `npm run typecheck && npx vitest run test/tags.test.ts && grep -c "DOODLE" src/main/prompt.ts`. Expected: PASS, and a count of 1 or more.
- [ ] **Step 3: Commit** `docs: teach the doodle tags and record the marker decisions`.

### Final gate

- [ ] Run `npm run check` (lint, typecheck, format check, all tests). Expected: PASS.
- [ ] Run one review over the whole branch (`/code-review`).
