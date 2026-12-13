# Strata assessment review

13 December 2026 · Version 0.1.0

This review copy fixes three reproducible issues in the original ZIP. The feed is synthetic. Browser checks ran against the updated copy. Physical phone evidence covers the earlier live-feed check only.

## Changes verified in the review copy

| Reproduction | Original result | Review copy |
| --- | --- | --- |
| On a desktop chart with about 60 hours of data, select 1h, zoom out and switch to 1m | The viewport center fell before the stored series. Just one candle touched the right edge. | The viewport opens on the first available window when the requested center precedes the data. The controlled example showed 148 candles. Valid historical centers stay fixed. |
| Tap a forming five-minute candle and send the remaining minute snapshots one at a time | Pattern Echo stayed unavailable after the candle became complete. | Updates in the pinned interval and historical repairs refresh the comparison. Incomplete windows remain excluded. |
| At 390 × 844, skip a bar, let the comparison become incomplete and press Backfill | Reopening the results panel moved the control down about 344 pixels, outside the viewport. | Feed lab precedes the variable-height results on narrow screens. The button kept its position during repair. |

The original memory check could sample zero live bars before the initial history render. The revised check waits for visible candles before recording the baseline. It tests stream progress against an already loaded series.

## Assessment findings

| Criterion | Evidence and remaining limits |
| --- | --- |
| Streaming and recovery | History and updates share UTC alignment and revision rules. Browser tests exercise duplicate delivery, corrections, a withheld bar, repair and manual reconnect. The simulator replays two hours of overlap. Older corrections would require a sequence-based replay contract. |
| Scales and interaction | Core tests cover anchored zoom, detached views and price precision. Browser checks cover drag, zoom, timeframe changes, resizing and tapping. A continuous time scale preserves gaps. Scheduled market closures would require a calendar. |
| Integration and teardown | A vanilla JS demo and a strict TypeScript consumer use the public entry point. The chart owns its canvases, observer, frame callback and input listeners. The host owns the socket and retry timer. The memory run below checks chart teardown while the host stays connected. |
| Portability | The store, grouping, view, scales and search in src/core.js run in Node without the DOM. A Flutter port would replace the Canvas calls in src/render.js and browser bindings in src/index.js. No native port is included. |
| Product decisions | Integrity Lens shows incomplete groups and later repairs. Pattern Echo rejects incomplete comparisons and shows the five subsequent bars for each disjoint match. Search results describe historical similarity. See [research and trade-offs](RESEARCH.md). |
| Data handling | The chart uses bounded instance storage and renders a viewport slice. The demo keeps a small recent cache inside its module. No provider keys are used. Data sent to the browser remains inspectable. |

## Chrome memory profile

Chrome 158.0.8127.108 ran the demo over a local WebSocket for 301 seconds. Alongside it, a second chart held 100,000 candles and received 60,000 accelerated updates in 1,200 batches. Each interval included timeframe changes, comparisons and 20 extra chart creation and destruction cycles, totaling 600 cycles. The demo grew by 299 candles. No page errors were recorded.

| Sample after garbage collection | JS heap (MiB) | DOM nodes | JS listeners | Canvases |
| --- | ---: | ---: | ---: | ---: |
| Demo only | 2.52 | 235 | 50 | 2 |
| 10 seconds | 13.01 | 239 | 57 | 4 |
| 300 seconds | 13.20 | 239 | 57 | 4 |
| Stress chart destroyed | 3.06 | 235 | 50 | 2 |

Counts stayed constant across all 30 working samples and returned to baseline after teardown. Retained JS heap rose 0.19 MiB between seconds 10 and 300. After release, heap was 0.54 MiB above the initial sample with the live demo still running. These results cover the measured workload only. They exclude GPU allocations, total process memory and multi-hour use.

Run `npm run memory:browser` with installed Chrome. The [original profile](browser-profile.json) is from before the final touch changes. A [new five-minute run](audit-profile.json) of the submitted build recorded a zero-bar initial sample, then 3,598 loaded bars and 3,897 at release. Node and listener counts briefly rose at second 230 and recovered by second 240. After release the baseline counts returned. The [review copy](candidate-profile.json) passed a separate 61-second check with 12,000 updates and 120 cycles. It went from 3,598 to 3,659 live bars and returned to 239 nodes, 50 listeners and two demo canvases after teardown. Forced collections affect timing.

## UX review

The original chart captured vertical swipes and made page navigation difficult on small screens. The interaction surface now permits vertical scrolling, keeps horizontal drag and pinch, and tracks a tapped candle by timestamp. Touch controls have a minimum height of 44 CSS pixels. The plot adapts to short landscape screens. The empty comparison state no longer reserves the full results panel on touch screens.

All eleven core tests, the strict TypeScript consumer check and the Chrome, Firefox and WebKit browser suites passed. The suites include two simultaneous charts in an iframe and a shadow root, independent resizing and destruction, plus a forced socket close and automatic overlapping replay. Chrome also passed a 390 × 844 simulation at 3× pixel density with a tapped crosshair tracking the next update, two-contact pinch, horizontal drag, vertical page scroll and a change to 844 × 390. Desktop WebKit coverage does not establish native iOS Safari behavior.

## Physical handset check — Galaxy S24 Ultra

On 13 December 2026, the owner opened the temporary Wi-Fi demo on a Samsung Galaxy S24 Ultra (SM-S928B/DS). The source address and randomized Wi-Fi hardware address matched the supplied handset details. The owner confirmed the chart opened and the page reported a changing price with visible candles over the WebSocket. The test recorded completed check names only. Android and browser versions were not recorded.

Only feed activity was confirmed on the handset. The other five checks (tap, pan, pinch, rotation and replay) passed under emulation and remain unconfirmed on the phone.

### Mobile visual review

The [portrait preview](review/portrait.png) shows about 40 visible candles at 412 CSS pixels wide. The live view adapts to available plot width, while zooming or panning preserves the chosen range across rotation. The trade-off is less history on first load. A [fixed inspection strip](review/inspection.png) reserves space for time, coverage and prices, leaving the chart unobstructed. The strip takes a single row in [landscape](review/landscape.png). The [feed controls](review/repair.png) pair duplicate and correction actions above skip and backfill, with disconnect beside the heading. All four grid buttons were tested at 320, 360, 384 and 412 CSS pixels in three engines. These local browser previews show the revised layout. The earlier physical feed check preceded the revision.

### Repeatable visual checks

1. Open the demo on the phone. Confirm that prices change and the chart stays within the viewport.
2. Tap a candle and wait for two more bars. Check the timestamp, crosshair and selected period together.
3. Pan horizontally, pinch with two fingers and scroll vertically through the chart to the feed controls. Check that lifting one finger does not select a different candle.
4. Rotate in both directions. Inspect the time axis, price labels, match controls and **Go live** button for clipping.
5. Background the browser, return and verify live recovery. Withhold a bar, backfill it and inspect the grouped candle. Record any missed gestures, unexpected jumps or stale labels.
