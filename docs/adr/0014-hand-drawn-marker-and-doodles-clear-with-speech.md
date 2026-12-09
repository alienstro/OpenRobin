---
title: The overlay draws in a hand-drawn marker style, and doodles clear when the speech ends
status: accepted
date: 2026-12-09
issue: 'none (design: docs/superpowers/specs/2026-12-09-robin-marker-and-doodles-design.md)'
---

## Context

The overlay drew machine-perfect shapes: a 4 px pen-blue stroke on a white halo at 70%. On a dark
app the halo looked grey, the dashed box looked like a selection marquee, and the arrow label
covered the target. The user picked "Robin's marker" from five options: the shapes look as if
the robin draws them with a pen.

The user also wants the robin to doodle on the screen, for example a star or an apple. HeyClicky
does a similar thing: it sketches while it talks and clears the sketches when the voice stops.

## Decision

- All overlay shapes use Rough.js (`roughjs`, MIT). The seed of each shape is its annotation id,
  and the paths are local to the shape. So a pinned shape keeps the same wobble when it moves.
- Each path draws on in about 700 ms. Under `prefers-reduced-motion: reduce`, it shows at once.
  A redraw after a move does not animate again.
- Labels are the robin's notes: Kalam (ADR 0006) in pen blue on paper. The arrow label sits at
  the tail, so it never covers the target.
- Two new tags: `DOODLE` picks one of 12 built-in doodles, and `SKETCH` sends strokes in a 0..100
  box. Both become one shape kind, `doodle`. All marks stay pen blue (ADR 0006).
- A doodle has no fade timer and no pin. It clears 1.5 s after the speech of its answer ends:
  done, error or abort. In a walkthrough step it stays until the step ends.
- An over-long `SKETCH` drops in silence. The robin never speaks its numbers.
- A doodle stroke splits at each turn of 75° or more (#57). A 2-point piece draws as a straight
  line, and a longer piece draws as a smooth curve. So a blocky sketch keeps square corners, and
  a circle stays round. The rule measures the turn on the 0..100 points, so a circle that the box
  stretches stays smooth. A corner also needs one side of 5 units or more, because whole-number
  points give a small circle turns of 90°. The rule applies to the built-in doodles too: the star, the sparkle and
  the check get sharp tips, and the heart gets a sharp cusp. The round strokes turn 73° or less.

## Consequences

- The app has one more dependency. Vite bundles it into the renderer, so it is a dev dependency.
- The shapes change their look a little with each new id. A screenshot test of the overlay
  must fix the ids.
- A doodle that the model puts in a wrong place stays until the speech ends.
- A new doodle in the set needs only new strokes in `src/shared/doodles.ts` and one name in the
  prompt.
- A round shape with fewer than 5 points draws as a polygon. The prompt tells the model to give
  a round shape 8 or more points. A new built-in round stroke must turn less than 75° at each point.

## Other options considered

- **Own seeded jitter code.** No dependency, but more path math to write and maintain.
- **Only the named set, or only free sketches.** The set alone cannot draw "anything else". Free
  sketches alone look uneven, because models draw poorly from coordinates.
- **A 6 s fade for doodles, as for pointers.** A drawing that explains an idea must stay while
  the robin talks about it, and a long answer is longer than 6 s.
- **3D models and photo cards (as HeyClicky has).** Separate projects.
- **Straight segments for each `SKETCH` stroke (#57).** A sketched circle becomes a polygon, and
  the renderer needs a new flag to tell a sketch from a built-in doodle.
- **A curve mark for each stroke in the `SKETCH` grammar (#57).** It costs characters of the
  1200 limit, and the model must remember it. Today's tags without the mark stay rounded.
