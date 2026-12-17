# OpenRobin demo video

This folder holds the source of `docs/media/openrobin-demo.mp4`. The video is about 68 s long, 1920x1080, 30 fps, with no audio. It is a [HyperFrames](https://hyperframes.heygen.com) composition: one HTML file and one GSAP timeline.

Each scene is a real screen recording of the running app on macOS, with the real model through OpenRouter. Nothing in the scenes is a mock-up:

- The stage is a clean Chrome window (a new, empty profile, logged out) with the public OpenRobin GitHub page. All other windows were hidden.
- The spoken questions come from WAV files that the macOS `say` voice made, given through `OPENROBIN_FAKE_MIC`. The typed question is typed into the real ask box through the Chromium debug port (`scripts/cdp.mjs`). The transcription, the answers, the marks and the clicks are real.
- The clips in `assets/clips/` play at 1.5× speed, and each scene says so. The agent scene cuts out 7 s in which the approval card waited for the spoken "Allow all".
- The Dock is cropped out. The subtitles are the robin's own words, from the app log.
- The owner's full name in the GitHub Contributors list is hidden in each frame: the name area gets the page background, except where an OpenRobin card covers it.

The robin art is in `assets/`.

## Render

Needs Node.js, ffmpeg and Chrome Headless Shell (`npx hyperframes doctor` checks them). Run from this folder:

```sh
npx hyperframes check
npx hyperframes preview
npx hyperframes render -q standard -o /tmp/raw.mp4

# Make the small MP4 and the GIF that the main README shows
ffmpeg -i /tmp/raw.mp4 -r 24 -c:v libx264 -crf 32 -preset slow -pix_fmt yuv420p -movflags +faststart -an ../media/openrobin-demo.mp4
ffmpeg -i ../media/openrobin-demo.mp4 -vf "fps=5,scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5" -loop 0 ../media/openrobin-demo.gif
```

GSAP and the fonts are in `assets/`, so a render needs no network.
