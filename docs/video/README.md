# OpenRobin demo video

This folder holds the source of `docs/media/openrobin-demo.mp4`. The video is 41 s long, 1920x1080, 24 fps, with no audio. It is a [HyperFrames](https://hyperframes.heygen.com) composition: one HTML file and one GSAP timeline.

Each scene is a real screenshot of the running app, with a short caption. The screenshots come from `docs/shots/` and were taken in the nested KWin (`scripts/nested-kwin.sh`) with the mock model, so no real key and no private content appear. The robin art is in `assets/`. The two desktop shots (`listening.png`, `speaking.png`) are crops of `ui-listening.png` and `ui-speaking.png`.

## Render

Needs Node.js, ffmpeg and Chrome Headless Shell (`npx hyperframes@0.10.2 doctor` checks them). Run from this folder:

```sh
npx hyperframes@0.10.2 check
npx hyperframes@0.10.2 preview
npx hyperframes@0.10.2 render -q standard -o /tmp/raw.mp4

# Make the small MP4 and the GIF that the main README shows
ffmpeg -i /tmp/raw.mp4 -r 24 -c:v libx264 -crf 32 -preset slow -pix_fmt yuv420p -movflags +faststart -an ../media/openrobin-demo.mp4
ffmpeg -i ../media/openrobin-demo.mp4 -vf "fps=5,scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5" -loop 0 ../media/openrobin-demo.gif
```

GSAP and the fonts are in `assets/`, so a render needs no network.
