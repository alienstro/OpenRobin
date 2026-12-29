# OpenRobin and Freefall benchmarks

[Watch the 25-second comparison](openrobin-vs-freefall.mp4) · [Read the live results](live.md) · [Download the live trials](live.csv)

The video shows one additional pair of requests. The live report covers the original 10 pairs.
The test used a local OpenRobin build. The changes in that build do not ship with this report.

## Offline caption test

On 29 December 2026, each version ran the same question 20 times on one Apple M5 Mac.
The question was “What does the result label say?”
The answer was “It says No search yet.”

| Version                       | First text median | First text p95 | Full text median | Full text p95 |
| ----------------------------- | ----------------: | -------------: | ---------------: | ------------: |
| Freefall 97f98bf              |           19.5 ms |          27 ms |            68 ms |         76 ms |
| OpenRobin 4d3e0c1             |          44.06 ms |       45.11 ms |         44.06 ms |      45.11 ms |
| OpenRobin with early captions |          11.14 ms |       11.22 ms |         43.83 ms |      44.91 ms |

Each timer starts at push-to-talk release. The p95 is the 19th fastest of 20 runs.
The simulators use a fixed transcript and send seven characters every 10 ms.
Freefall sends command syntax around the answer. OpenRobin sends plain text.
Freefall includes WebSocket delivery to its simulated client. OpenRobin stops at the call to sendBubble in the main process.
OpenRobin uses a placeholder image, disables memory, and simulates audio playback.
Neither test measures screen capture, real models, sound output, or display time.
This comparison cannot establish which desktop app responds faster in use.

### Check the measurements

The [caption times](caption-times.csv) include the original build and the local build with early captions.
The local build sends the first words to the overlay before voice playback starts.
The [Freefall data](speed-result-local.json) includes the original timestamps.

Use [Freefall at 97f98bf](https://github.com/walidboulanouar/freefall/tree/97f98bf46f8c0a16b076d06df7ee9cda64954deb) with Python 3.11 and the dependencies from pyproject.toml.

```sh
mkdir -p ../results
PYTHONPATH=src .venv/bin/python scripts/bench_speed.py --scenario answer --stt-ms 0 --ttft-ms 0 --decide-ms 0 --jitter 0 --endpoint release:0 --scratch ../results --label local --runs 20
```

Subtract endpoint_ms from answer_ms and answer_full_ms for each run before you calculate percentiles.
Freefall records times relative to the end of speech. The simulated release can occur before that time.
