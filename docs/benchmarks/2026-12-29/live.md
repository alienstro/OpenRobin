# Live screen answers on 29 December 2026

OpenRobin sent the first text sooner in 9 of 10 pairs.
OpenRobin took 31% less time than Freefall to send the first text, based on the two medians.
Both apps used Google Gemini 3.1 Flash Lite through OpenRouter with reasoning off.

| Final series | Median time to first text | Replies with the label | Median time to label in matched pairs |
| ------------ | ------------------------: | ---------------------: | ------------------------------------: |
| OpenRobin    |                1,119.5 ms |                  10/10 |                              1,120 ms |
| Freefall     |                  1,621 ms |                   6/10 |                            2,017.5 ms |

Six pairs contained the label in both replies. OpenRobin supplied it sooner in five of those pairs.
The first text can be a status notice. Freefall sometimes reported a clipboard action in the simulated app.
Some replies added claims about later searches. The label check alone cannot establish full accuracy.

## Method

The test used an Apple M5 Mac and a local build of OpenRobin based on 4d3e0c1.
The video uses the local decision numbers for two changes.
ADR 0031 lets the first caption appear before voice playback.
ADR 0032 disables optional reasoning for screen answers with Gemini 3.1 Flash Lite.
These measurements apply only to that build and this question.
It used [Freefall 97f98bf](https://github.com/walidboulanouar/freefall/blob/97f98bf46f8c0a16b076d06df7ee9cda64954deb/scripts/bench_speed.py).
The apps took turns. The first app changed after each pair.
Both apps sent the same 872 × 576 JPEG from Freefall's BenchFixture and the question “What does the result label say?”
The expected text was “No search yet”. The comparison ignored case.

A local relay checked the model, image and question before each live request.
The relay sent both streams to OpenRouter. Each app kept its own prompt and protocol.
Freefall had its simulated accessibility table and safety decider.
The harness replaced its scripted planner with its OpenRouter provider.
OpenRobin used its normal answer loop with memory off and a simulated overlay.
Neither app controlled the desktop.

The clock started at push-to-talk release. Freefall reported the first say or say.partial event at its simulated client.
OpenRobin reported the first sticky caption at sendBubble, before Electron delivered it.
The label clock stopped at the first event that contained the expected text.
Freefall reports the first complete say event. OpenRobin reports the last sticky caption.
These events can have different meanings. Do not compare them as task completion times.

This test includes real network and model time. It excludes microphone input, transcription, screen capture, display time and voice playback.
The sample covers one question. Machine load and provider latency varied.
The results do not establish which app completes general desktop tasks faster.

## Other trials

The [raw data](live.csv) includes the answer text and timing in milliseconds. Blank fields indicate missing data.
The verification rows supply the table above. Each pair number starts again in each series.

- The pilot checked the connection. An incomplete trial lacked provider metadata.
- In 12 low-effort pairs, OpenRobin took a median of 1,342.5 ms to send text. Freefall sent text in 11 trials.
- Four off-trial pairs tested the setting in the relay. The verification series used the application code.
- The short-prompt trial stopped after two pairs under heavy system load. Both OpenRobin answers still included extra text. The final code excludes that prompt.

The CSV records about USD 0.055 in reported usage. It excludes any charge for calls without usage data.
See also the [offline benchmark](README.md).

## Video of one additional pair

[Watch the 25-second comparison](openrobin-vs-freefall.mp4) or [inspect the recorded events](video-run.json).
The dashboard shows two separate requests with Gemini 3.1 Flash Lite.
The video aligns the clocks at key release and shows the recorded replies at their event times.
OpenRobin sent text at 2.292 seconds. Freefall sent text at 2.367 seconds.
The original 10 pairs exclude this additional pair.

The video uses a benchmark dashboard. It has no audio or native desktop footage.
Freefall's reply mentions a clipboard action and a later search. The test involved a simulated desktop.
