# Reply tags

The model writes plain speech. It adds tags inside the text to mark places on the screen.
OpenRobin removes each tag before it speaks or shows the text. It runs each tag when the voice
starts the sentence that holds the tag. Tag names do not depend on case.

```
Open the File menu [POINT:42,18:File menu], then choose Save As [POINT:60,120:Save As].
[SUGGEST:How do I change the file type?][SUGGEST:Where does it save?]
```

## Tags

| Tag                                      | Effect                                                          |
| ---------------------------------------- | --------------------------------------------------------------- |
| `[POINT:x,y:label:screenN]`              | The robin flies to the spot and draws a ring there              |
| `[RING:x,y:label:screenN]`               | A ring, with no flight                                          |
| `[BOX:x,y,w,h:label:screenN]`            | A highlight box. `x,y` is the top-left corner                   |
| `[ARROW:x1,y1,x2,y2:label:screenN]`      | An arrow from `x1,y1` to the tip at `x2,y2`                     |
| `[LINE:x1,y1,x2,y2:label:screenN]`       | A line                                                          |
| `[DOODLE:name:x,y,size:label:screenN]`   | A doodle from the set. `x,y` is the centre, `size` the width    |
| `[SKETCH:x,y,w,h:strokes:label:screenN]` | A free sketch in the box. See [Doodles](#doodles)               |
| `[SUGGEST:question]`                     | A follow-up pill. Up to 3 show after the answer                 |
| `[WALKTHROUGH:Title\|goal\|goal...]`     | A plan with 2 to 15 steps. See [walkthrough.md](walkthrough.md) |
| `[SKIP:reason]`, `[FINISH:why]`          | Walkthrough only: the step is done, or the task is done         |
| `[REMEMBER:name: value]`                 | A lasting preference of the user. See [memory.md](memory.md)    |

- Coordinates are pixels of the screenshot of that screen. `0,0` is the top-left corner.
- `label` is optional (up to 40 characters). `screenN` is optional too: `screen1` is the default.
  Write `[POINT:10,20::screen2]` for a screen with no label.
- A doodle or a sketch clears about 1.5 s after the speech of its answer ends. In a walkthrough
  step it stays until the step ends.
- A shape fades after 6 seconds. Many shapes can show at the same time. Where the screen can be
  watched, a shape stays on its target and follows it: see [pinned-annotations.md](pinned-annotations.md).
- `WALKTHROUGH`, `SKIP`, `FINISH` and `REMEMBER` have free text. The text cannot hold `]`. The
  app never speaks them.
- A tag that is not valid is dropped and never spoken. A tag for a screen that does not exist
  is dropped. Text such as `press [Enter]` is spoken as it is.
- A tag after a full stop belongs to the sentence before it.

## Screens

The model gets one image for each screen (up to 4), each with a caption such as
`screen2: 1568x882 pixels`. Screen 1 is the screen that holds the pointer. The other screens
follow from left to right. OpenRobin maps the pixels of each image to the logical pixels of its
display, so the scale factor and the downscale are both handled.

## Doodles

The robin draws in a hand-drawn marker style (ADR 0014).

- `DOODLE` names one of: `star`, `heart`, `apple`, `sun`, `cloud`, `smiley`, `check`, `cross`,
  `question`, `exclamation`, `lightbulb`, `sparkle`. The size is clamped to 24..400 pixels. An
  unknown name drops the tag.
- `SKETCH` strokes are points `x y x y ...` in a 0..100 box, split by `;`. The app scales them
  into `x,y,w,h`. A sketch has 8 strokes at most, 2 to 48 points in each stroke, and 1200
  characters at most. A value outside 0..100 is clamped. A broken stroke drops the whole tag.
  An over-long sketch is dropped and never spoken.
- A turn of 75° or more in a stroke draws as a sharp corner, with straight sides. A gentler turn
  draws as a smooth curve, so a round shape needs 8 or more points. A turn between two sides
  shorter than 5 units stays smooth, so a small circle stays round. The built-in doodles use the
  same rule.
- The robin does not fly to a doodle, and a doodle has no pin.

```
An apple a day [DOODLE:apple:700,400,120:An apple]. A roof is two lines [SKETCH:600,300,200,120:0 100 50 0 100 100].
```
