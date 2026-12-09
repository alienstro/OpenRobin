# Robin's marker pointers and doodles: design

Date: 2026-12-09. Status: draft, waiting for approval.

## Intent

The overlay draws machine-perfect shapes now: a 4 px pen-blue stroke on a white halo at 70%.
The user picked "Option 2: Robin's marker" from the design canvas
(https://claude.ai/artifact/KWhvhKtg7e3jJe1sxtnLQG). The shapes must look like the robin
draws them with a pen. The user also wants the robin to doodle on the screen, for example a
star or an apple.

Prior art: HeyClicky draws "hand-drawn, Excalidraw-style" shapes. It sketches while it
talks, and it clears the sketches when the voice stops. Its source is private, so we copy the
behavior, not the code.

## Goals

1. Ring, box, arrow and line look hand-drawn: a wobbly marker stroke that draws on.
2. Labels look like the robin's notes: Kalam on a small white paper note.
3. The arrow label sits at the tail of the arrow, so it never covers the target.
4. The robin can draw a doodle from a built-in set (star, apple, ...).
5. The robin can draw a free sketch of anything that the set does not hold.
6. A doodle or a sketch stays while the robin speaks the answer, then it clears.

## Non-goals

- 3D models and photo cards (HeyClicky has them). Each one is a separate project.
- The user draws on the screen (HeyClicky's Ctrl + Option). Separate project.
- Colour doodles. All marks stay pen blue (ADR 0006: pen blue is the only action colour).
- A doodle that follows its target (a pin). Only ring, box, arrow and line have pins.

## Anti-goals (failure, even if it works)

- A pinned shape shakes or changes its wobble each time that it moves.
- A doodle covers the control that the user must click.
- A doodle stays on the screen after the voice stops.
- A long sketch tag delays the first spoken word in a clear way.
- The draw-on motion plays for a user who asked for reduced motion.

## Constraints

- A tag holds no more than 240 characters today (`MAX_TAG_CHARS` in `src/shared/tags.ts`).
- The model gives pixels of the screenshot. `resolveTag` maps them to overlay CSS px.
- `holdMs: null` means that the app removes the shape. The pin code and walkthroughs use it.
- `src/shared/*` has no Electron imports, so the unit tests in `test/` can run it.
- Kalam is already bundled for the robin's notes (ADR 0006).
- Labels and all text keep a contrast of 4.5:1. The marks keep 3:1 (WCAG 1.4.11).

## Approaches

### How the shapes get their wobble

| Approach              | Trade-off                                                                                                                                                  |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rough.js (picked)** | The MIT library behind the Excalidraw look, about 9 kB gzip. It takes a `seed`, so the same shape gets the same wobble on each redraw. One new dependency. |
| Own seeded jitter     | No dependency, but we must write, test and maintain the path math.                                                                                         |

Picked by the assistant on "proceed". Reason: a fixed seed solves the pin shake, and it is
the usual practice to reuse a tested library for this.

### How the model tells the robin what to draw

| Approach                          | Trade-off                                                                                      |
| --------------------------------- | ---------------------------------------------------------------------------------------------- |
| Named set only                    | Small tags and a reliable look. The robin cannot draw outside the set.                         |
| Free sketch only                  | The robin can draw anything. Models draw unevenly from coordinates, and a sketch costs tokens. |
| **Set plus free sketch (picked)** | The set covers common doodles with a good look. The sketch covers the rest. Most work.         |

Picked by the assistant on "proceed". Reason: the user named a star and an apple. A set
gives those a good look, and the sketch keeps "etc etc" open.

## Design

### 1. Marker restyle (renderer only)

- `src/renderer/annotations.ts` builds each shape with the Rough.js generator and puts the
  result into SVG `<path>` elements. The seed is the annotation `id`, so `update()` keeps
  the same wobble.
- Shape forms: ring = a rough ellipse that overshoots its start; box = a rough rectangle;
  line = a rough line; arrow = a rough curve with a slight bow and an open two-stroke head.
- Each shape is drawn twice, as today: a paper halo (9 px, 90% opacity), then the pen
  stroke (4 px, `--pen`), with round caps.
- Draw-on: each path animates `stroke-dashoffset` from 1 to 0 with `pathLength="1"`, in
  about 700 ms. Under `prefers-reduced-motion: reduce`, the shape shows at once.
- Labels: Kalam 700, 16 to 18 px, `--pen` text on a white note, a small shadow, a turn of
  -2°. The arrow label moves to the tail. Ring and box labels stay below, with the current
  fallback to above.
- `overlay.css` and `index.html` lose the dashed box and the `#ann-head` marker.

### 2. Doodle and sketch tags (shared code)

New tags in `src/shared/tags.ts`:

```
[DOODLE:name:x,y,size:label:screenN]
[SKETCH:x,y,w,h:strokes:label:screenN]
```

- `DOODLE`: `name` is one of the set below. `x,y` is the centre. `size` is the width in
  screenshot px, clamped to 24..400. An unknown name drops the tag.
- `SKETCH`: `x,y,w,h` is the box of the sketch. `strokes` are polylines in a 0..100 box:
  points as `x y x y ...`, strokes split by `;`. Limits: 8 strokes, 48 points in each
  stroke, numbers only, each value clamped to 0..100. A broken stroke drops the whole tag.
  `SKETCH` gets its own tag limit of 1200 characters, as `WALKTHROUGH` has its own.
- `Shape` in `src/shared/annotations.ts` gains
  `{ kind: 'doodle'; x; y; w; h; strokes: number[][] }`. `resolveTag` maps the box. A
  `DOODLE` resolves to the same kind, with the strokes of its set entry.
- The set lives in a new `src/shared/doodles.ts`: each doodle is a list of polylines in the
  same 0..100 box, so the renderer has one code path. First set (12): `star`, `heart`,
  `apple`, `sun`, `cloud`, `smiley`, `check`, `cross`, `question`, `exclamation`,
  `lightbulb`, `sparkle`.
- The renderer draws each stroke as a Rough.js `curve` with the marker style and draw-on.
  The strokes draw one after another.
- Calls made in the builder check (the assistant's calls):
  - The strokes scale to the box. A `DOODLE` box is square: `w = h = size`.
  - A doodle label sits below the box, with the same fallback to above as a ring label.
  - The robin does not fly to a doodle. Only `POINT` makes it fly.

### 3. Lifetime

- Ring, box, arrow and line keep today's rules: 6 s fade, a pin, or the end of a step.
- A doodle or a sketch gets `holdMs: null` and no pin. The loop keeps its id. When the
  speech of that answer ends, the loop sends `sendAnnotationDrops(ids)` after a grace time
  of about 1.5 s. `cancelCurrent` already clears all shapes.
- The drop runs in each end state of the speech: done, error and abort. The app has no
  voice-off mode, so each answer has a speech end.
- In a walkthrough step, a doodle acts as the other shapes do and stays until the step ends.

### 4. Prompt and docs

- `src/main/prompt.ts` teaches both tags, the doodle names, and these rules: doodle to
  explain an idea or when the user asks for a drawing; no more than 2 doodles or sketches in
  one answer; never put a doodle on the control that the user must click; prefer `DOODLE`
  over `SKETCH`.
- `docs/annotation-tags.md` gets the two tags and the lifetime rule.
- A new ADR records two decisions: the hand-drawn style with Rough.js and a seed for each
  shape, and the rule that doodles clear when the speech ends.

### 5. Tests

- `test/tags.test.ts`: parse `DOODLE` and `SKETCH`; drop an unknown name, a bad number, too
  many strokes or points, and a tag over the limit.
- `test/annotations.test.ts` (or the file that tests `resolveTag`): map the doodle box.
- A test of `src/shared/doodles.ts`: each doodle has strokes inside 0..100.
- A small renderer test, if the current setup allows it: the same `id` gives the same paths.

## Left to the builder

- The exact Rough.js options (`roughness`, `bowing`) and the label sizes, matched to the
  canvas mockup.
- The polylines of the 12 doodles.
- Where the loop learns that the speech of an answer ended.
- The ADR number: the highest number on `main` plus one.

## Order of work

The restyle (part 1) ships first, because it stands alone and has the least risk. Parts 2
to 4 add the doodles on top of it.
