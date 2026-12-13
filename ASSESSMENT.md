# MyChart review guide

13 December 2026 · Version 0.1.0

The demo follows one question through the whole chart. If a historical move looks familiar, is there enough data to compare it fairly?

## Two-minute walkthrough

Open the [live demo](https://mychart-production-f491523e.up.railway.app/) on desktop or mobile. The market and prices are synthetic. The hosted simulation runs continuously, so the initial gaps may have scrolled out of view. For a fresh start, run `npm ci` and `npm start` locally and open the printed address.

1. **Watch a forming candle close.** The first tick opens a candle. The second revises it in place. A new bar changes the stored count, while a closing update preserves it. Select **Duplicate** and check the log. **Correct past bar** changes an earlier high.
2. **Inspect a gap.** Stay on 1m and press **Skip next bar**. Both revisions of one timestamp are withheld. A newer timestamp reveals the gap and enables **Backfill**. Wait for two newer candles so the gap enters the default comparison. The affected slot turns amber and the panel identifies the missing timestamp.
3. **Recover a comparison.** Try **Find previous complete window**, then **Latest**. Press **Backfill**. The visible missing count drops, the recovered candle is marked blue and the comparison reappears. The initial seed also has two intentional omissions. They are separate from the withheld candle.
4. **Inspect an actual match.** Select a date in Pattern echo. The plot centers on twelve blue-highlighted candles followed by five teal-highlighted candles. Check the close at either end of the outcome. Choose **Back to selection**, then **Go live**.
5. **Exercise the viewport and replay.** Drag into the past and switch between 1m and 5m. A grouped candle may have missing minutes even if it has a price. Disconnect for five seconds and reconnect. The log distinguishes replayed snapshots from newly restored timestamps. The chart keeps its historical position until you resume following.

[Desktop](review/desktop.png) · [Dark mode](review/dark.png) · [Portrait](review/portrait.png) · [Touch inspection](review/inspection.png) · [Historical match in landscape](review/landscape.png) · [Gap and recovery](review/repair.png)

## Verification

The checks below passed locally on Windows x64 with Node.js 25.0.0. The browser suite also exercises the guide, keyboard focus restoration, zoom controls, integrity toggle, match previews and mobile navigation.

| Check | Evidence |
| --- | --- |
| `npm test` | 17 tests. Includes 1,200 mixed updates checked against a reference aggregation, exhaustive comparison ranking, eviction, incomplete groups, axis label collisions and anchored zoom. |
| `npm run typecheck` | Strict TypeScript consumer. A separate local package installation also resolved the public entry point and declarations without importing internal modules. |
| `npm run browser:all` | Chrome 158.0.8127.108, Firefox 162.0 and WebKit 27.2. Includes real WebSocket replay, a controlled disconnect and stream reset, keyboard interaction, 100 updates in a single paint, rejected updates without redraw, iframe and shadow-root isolation, resizing and teardown. |
| Mobile browser | Chrome touch emulation at 390 × 844 and 3× pixel density exercised a tap carried across a tick, two-contact pinch, pan, vertical page scrolling and landscape rotation. At 360 and 412 pixels, the mobile WebSocket demo recovered missed bars after disconnecting and reconnecting. The three engines checked 320, 360, 390 and 412 pixel quote positions across forming and closing updates. |
| Offline page | `npm run offline` regenerated `MyChart-phone.html`. Chrome emulation completed all six checks using the local timer. |
| Physical device | An earlier live WebSocket check on a Galaxy S24 Ultra confirmed loading and changing prices. Tap, pan, pinch, rotation and reconnect remain unverified on the physical handset. The revised layouts were checked in browsers. |

## Engineering decisions that changed during review

| Observed issue | Change and trade-off |
| --- | --- |
| Switching from a zoomed-out 1h view to 1m could center the viewport before the stored series. | Use the earliest available window when the prior center predates history. Preserve valid centers. |
| A pinned five-minute candle stayed ineligible after the final minute arrived. | Refresh the selection when its bucket changes or a repair changes historical eligibility. Keep search off the pointer-move path. |
| A feed correction or replay reset the zoom while reviewing a match. | Keep the match selected by timestamp when its rank changes. Refresh its highlight in place and skip the search for duplicate replays. |
| Zooming immediately after loading history could open on older prices. | Fit the live viewport before applying the first zoom. The browser suite checks that zooming before and after the first paint shows the same candles. |
| A floating inspector hid candles on narrow screens. Axis labels could show through the live quote. | Reserve readout space above the plot. Give cursor labels priority over the quote and grid text. Very short embeds retain a floating readout. |
| The comparison panel moved the repair button when results changed height. | Place the feed controls above the results on phones. Reserve enough room for both quote states. |
| A reconnected simulator could reuse timestamps with unrelated prices. | Each simulation has a stream identifier. A generation change replaces history and clears stale selections. |

## Local performance

`npm run bench` used 100,000 generated OHLC snapshots, five warm-up batches and 30 measured batches. Entries are milliseconds per operation. The percentiles describe batch averages on this machine. Data generation for initial history, Canvas drawing, compositing and network latency are outside these timings.

| Operation | Operations per batch | Median | p95 |
| --- | ---: | ---: | ---: |
| Load 100,000 observations | 1 | 10.296 | 18.238 |
| Append at capacity | 100 | 0.165 | 0.182 |
| Layout at 1024 × 480 | 100 | 0.004 | 0.006 |
| Search 100,000 candles | 1 | 2.091 | 6.208 |

The three JavaScript files totaled 33,526 bytes in this checkout, or 10,795 bytes when concatenated and compressed together with gzip. Actual transfer sizes depend on server settings. The WebSocket server, compiler and browser automation tools are development dependencies.

`npm run memory` retained 100,000 observations during 20,000 additional appends. After forced collection the heap delta ranged from 9.71 to 9.76 MiB across ten samples and fell to 0.20 MiB above baseline after clearing the store.

## Browser memory

The [five-minute Chrome profile](browser-profile.json) kept the live demo connected while a second chart held 100,000 candles, accepted 60,000 more updates and switched timeframes. A further 600 short-lived instances were created, resized and destroyed. The [test](test/browser-memory.js) waits for live data before sampling, forces garbage collection and checks browser errors, feed progress, retained heap and resource counts.

A live tick between garbage collection and the DOM count can include both old and new match listeners in a reading. The profiler retries a sample only when a WebSocket message arrives during measurement. Three interrupted attempts fail the test.

| Sample | Live bars | JS heap | DOM nodes | JS listeners | Canvases |
| --- | ---: | ---: | ---: | ---: | ---: |
| Initial demo | 3,598 | 2.60 MiB | 475 | 61 | 2 |
| Stress test at 300 s | 3,747 | 13.66 MiB | 479 | 69 | 4 |
| After teardown at 301 s | 3,748 | 3.14 MiB | 475 | 61 | 2 |

The run recorded no page errors. The demo gained 150 bars and the final JavaScript heap was 0.53 MiB above the initial sample. DOM, listener and canvas counts returned to baseline. This checks for retention under one workload. Forced collection affects timing, and these counters cannot rule out long-term leaks or measure GPU memory.

## What remains outside the demo

The time scale assumes a continuous market. A venue with scheduled closures needs a calendar. The simulator's overlap covers two hours of historical revisions, so a production integration would need sequence-based replay for older corrections. The browser can inspect any prices it receives. Access controls, retention policy and secrets belong on the server.

For a Flutter port, the first step is to reproduce the data and scale tests in Dart. Keep the UTC bucket rules, deterministic revision ordering and viewport transforms. Replace the two Canvas layers with painters and route native gestures through the same viewport operations. The current implementation targets web browsers.

See [research and alternatives](RESEARCH.md) and the [integration contract](README.md).
