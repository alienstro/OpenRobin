# Pinned annotations

A ring, box, arrow or line stays on its target when the window scrolls or moves. The shape does
not fade after 6 seconds. It stays until the target is gone, a new question starts, or 45 seconds
pass. Settings › On screen has a switch.

## How it works

1. When a shape appears, the app cuts a small picture of the target out of the screenshot that
   the model saw. This is a gray picture of about 160x160 pixels (a ring or a point) or the size
   of the box (up to 280). It has the native size of the screen: no resize, so a scroll of whole
   pixels gives an exact copy. The picture stays in memory only.
2. About every 1.5 seconds the app takes a new screenshot (one tick takes about 250 to 300 ms at
   2560x1600). It looks for the picture, first within 48 pixels of the old place, then within 320
   pixels. If it finds it, it moves the shape by the same distance. A scroll of more than 320
   pixels in one tick counts as "target gone".
3. The match compares the "ink" pixels (the ones that differ from the background) and ignores the
   worst 30%. The overlay still draws the ring, the label and the robin on the new screenshot. The
   app knows where they are, and it skips those pixels. A score of 0 is the same picture. A score
   above 12 is a different picture.
4. After 2 bad frames in a row the shape fades out: the target is gone. One bad frame can be a
   menu or a blink.
5. A target with no detail (a blank area) is not pinned. Its shape fades after 6 seconds.

A pattern that repeats (a grid of buttons, a list of equal rows) matches at many places. The
match nearest to the old place wins, so a shape does not jump to another row.

## Limits

- **Only where a screenshot shows no prompt.** KDE (Spectacle), X11 and macOS. On other Wayland
  desktops, `desktopCapturer` shows the portal picker, so the watcher stays off and shapes fade
  as before.
- **Cost.** One screenshot every 1.5 seconds while a shape is pinned. On KDE it is a Spectacle
  call of about 0.4 s plus a small match. The watcher stops when no shape is pinned.
- **Lag.** A shape follows with a delay of up to 1.5 seconds, and it moves in one step.
- **Moves with the content only.** The match finds a translation. A zoom, a rotation or a change
  of the content (a video, text that edits itself) is "target gone".
- **Window on top.** If another window covers the target, the shape fades.
- **No global events.** Wayland does not tell apps when a window moves. The watcher sees the move
  only through the screenshot.
- **Several screens.** Each shape is followed on its own screen.
