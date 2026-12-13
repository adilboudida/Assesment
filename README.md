# MyChart

MyChart is a real-time candlestick chart for the web. It flags missing prices inside a candle and compares a selected move with earlier periods that have complete data. The library uses JavaScript and Canvas 2D, ships with TypeScript declarations and has no runtime dependencies.

**[Open the live demo](https://mychart-production-f491523e.up.railway.app/)** · [Two-minute walkthrough](ASSESSMENT.md) · [Mobile preview](review/portrait.png) · [System design](SYSTEM_DESIGN.md) · [Product research](RESEARCH.md) · [API types](src/index.d.ts)

![MyChart showing a gap, a selected 12-candle window and three historical matches](review/desktop.png)

## Try the demo

Open [MyChart](https://mychart-production-f491523e.up.railway.app/) on a phone or desktop. The demo streams simulated BTC/USD prices over a secure WebSocket. No installation or sign-in is required.

To see how the chart handles a gap, select **Skip next bar** on the 1m timeframe. Wait for Pattern echo to flag the missing minute, then select **Backfill**. The chart marks the repair and recomputes the comparison.

For offline use, open [MyChart-phone.html](MyChart-phone.html) on GitHub, select **Download raw file**, then open the saved file in a browser. This version runs the same simulator on a local timer.

## Run the WebSocket demo

Use Node.js 22 or newer with npm. From the project directory run

```sh
npm ci
npm start
```

Open the printed address **on the computer running the server**. It defaults to [127.0.0.1:4173](http://127.0.0.1:4173) and selects an available port if needed. Set `PORT` to request a specific port. For a phone on the same Wi-Fi, see [Mobile testing](#mobile-testing).

The demo streams synthetic BTC/USD prices over a WebSocket. It seeds 3,600 one-minute intervals and omits two observations to expose a gap. One snapshot arrives each second. The first update opens a simulated minute and the next closes it. All timestamps are UTC.

The demo starts with your system theme. Use the moon or sun beside **Guide** to switch between [light](review/desktop.png) and [dark](review/dark.png). The browser remembers your choice when local storage is available.

## Two questions to ask about a chart

**Can I trust this candle?** Use **Integrity** to see missing source minutes even inside a populated 5m candle. Coverage measures the share of expected minutes received in the current view. The legend counts missing minutes and the number of displayed candles touched by backfills or historical corrections.

**When did a similar move happen, and what came next?** Select a candle to compare the 12 closes ending there. **Pattern echo** marks the first problem if the selection is incomplete. Choose **Find previous complete window** to recover. Select a match date to inspect the blue historical path and the teal five-bar outcome. **Back to selection** returns to the original window. **Go live** resumes following the stream.

Hover or tap to inspect. Drag to pan. Use the zoom buttons, pinch or scroll to change the visible range. The readout stays above the candles when the container is at least 150 CSS pixels high. On smaller screens the link below the chart jumps to Pattern echo. Hover over a match or focus its row to highlight its path before opening it.

Open **Guide** for shortcuts. Focus the chart, inspect with the left and right arrows, zoom with `+` and `-`, compare with Enter and resume with Escape.

## Embed the library

Serve `src/` next to your HTML. Give the host a definite height. A bundler can instead import `createChart` from `mychart-canvas` after installing this directory as a local package. See the [strict TypeScript consumer](test/consumer.ts).

```html
<div id="market" style="height:420px"></div>
<script type="module">
  import { createChart } from './src/index.js'

  const chart = createChart(document.querySelector('#market'), {
    interval: 60,
    capacity: 100000,
    precision: 2,
    onSelect: time => chart.compare(time),
  })

  chart.setData([{ time: 600, open: 10, high: 12, low: 9, close: 11 }])
  const candle = { time: 660, open: 11, high: 13, low: 10, close: 12 }
  chart.update({ ...candle, revision: 1, final: false })
  chart.update({ ...candle, high: 14, close: 13, revision: 2, final: true })
  chart.resize()

  window.addEventListener('pagehide', event => {
    if (!event.persisted) chart.destroy()
  })
</script>
```

Each chart owns one symbol. Replace its history when switching symbols. Your application owns the feed subscription, replay cursor and retry timer. Unsubscribe, cancel retries and call `chart.destroy()` on unmount. The [demo host](demo/main.js) shows the full flow.

Embedded charts default to light. Pass `theme: 'dark'` to `createChart` to start in dark mode. Each instance manages its own colors, so the host can display different themes side by side.

| Public interface | Contract |
| --- | --- |
| `setData(rows)` | Validate, deduplicate, sort and retain the newest `capacity` snapshots. Reset selection and follow live. |
| `update(snapshot)` | Return the merge status below. Accepted updates share one scheduled paint per frame. |
| `setTimeframe(seconds)` | Use a positive integer multiple of the base interval. Rebuild groups, clear comparisons and preserve a detached center where possible. |
| `setIntegrity(enabled)` | Toggle gap and history annotations. The underlying validation rules always apply. |
| `setTheme(theme)` | Pass `'light'` or `'dark'` to repaint both canvases without replacing history, resetting zoom or clearing the selected comparison. |
| `windowInfo(end?)`, `previousComplete(end?)` | Inspect the 12 selected time slots or find the closest earlier valid endpoint. |
| `compare(end?)`, `focusMatch(index?, options?)` | Compute a comparison, then focus a zero-based match or omit the index to focus the target. Pass `{ preserveView: true }` to refresh the highlight without moving the chart. |
| `zoom(factor)` | Multiply the visible span by a positive finite number. Use `0.8` to zoom in or `1.25` to zoom out. A tapped or keyboard-selected time anchors the change. |
| `reset()` | Resume adaptive live framing. |
| `resize(width?, height?)` | Repaint immediately. A ResizeObserver also tracks the host. An explicit size lasts until the host resizes. |
| `destroy()` | Abort input listeners, disconnect the observer, cancel pending paint, release data and remove both canvases. Safe to repeat. |
| `onRender(metrics)`, `onSelect(time)`, `onReset()` | Read render time, counts, coverage and follow state, receive a selected bucket timestamp, or respond to Escape. |

## Data and replay rules

Use full OHLC snapshots. `time` is the aligned bucket start in nonnegative UTC Unix seconds. Prices must be finite and fall inside the high and low. The timestamp and revision must be safe integers. `revision` defaults to zero and `final` defaults to true. Increment the revision when changing any field, including finality. Invalid records throw before the stored data changes.

| Condition | `update()` result |
| --- | --- |
| New latest timestamp, or insertion before a newer timestamp | `append` or `backfill` |
| Higher revision at the latest timestamp, or an older timestamp | `replace` or `correction` |
| Same revision with identical fields, or different fields | `duplicate` or `conflict`. Keep the first snapshot. |
| Lower revision, or a timestamp preceding a full buffer | `stale` or `expired`. Ignore it. |

Epoch-aligned groups keep the first open, maximum high, minimum low and last close. Empty intervals retain their horizontal space. Coverage counts through the most recent observation, excluding future minutes. A partial opening bucket can include unobserved minutes before the retained series. Scheduled closures would require a session calendar.

The [simulator](demo/market.js) keeps 7,200 snapshots. Reconnect requests the last timestamp with 120 minutes of overlap. Changed stream identity or a cursor outside retention triggers a full reset. Automatic retries back off from 0.5 to 8 seconds. A production feed with arbitrarily old corrections needs a consistent checkpoint and sequence-based replay.

## Comparison semantics

The default endpoint is the penultimate stored candle. An explicit endpoint is a bucket start in seconds. Each path contains 12 closes expressed as percentage changes from its first close. The search ranks historical paths by root mean square distance in percentage points. Every candidate and its next five observations must precede the target. The fifth subsequent close is compared with the last close in the matched path.

Missing, unfinished or nonpositive closes invalidate a window. The search greedily selects up to three non-overlapping 17-bar samples, favoring the earliest timestamp on a tie. `eligible` and `excluded` count possible starts in the stored array before overlap removal. `null` means an invalid target. An empty `matches` array means a valid target with no qualifying earlier sample. Recompute results after relevant changes. These are historical examples with no statistical significance guarantee.

## Design boundaries

- [Core](src/core.js) contains no browser dependencies. Port the store, aggregation, viewport, scales and search with the [reference tests](test/core.test.js) first. A Flutter host could reuse those rules and replace Canvas calls with `CustomPainter` and browser events with gesture callbacks.
- [Renderer](src/render.js) computes geometry from the visible slice. Binary search finds the range. Manual zoom spans 12 to 1,600 slots. Live mode targets 8.25 CSS pixels per candle at chart widths up to 540 px and 7.5 on wider charts, up to 90 slots. A transparent second canvas handles the crosshair and price labels independently.
- [Browser adapter](src/index.js) owns input, high-density backing sizes, scheduling and teardown. No animation loop runs while idle. The render time covers synchronous layout and drawing calls, excluding browser composition and search.
- Sorted arrays make historical reads straightforward. Mid-array insertion and eviction can move O(n) elements. Only affected groups are rebuilt on a write. A full comparison is synchronous and linear for the fixed window lengths. Its temporary scores use eight bytes per possible start. Avoid searching on pointer movement.
- Raw history stays in the chart instance. The demo keeps a bounded recent cache in module scope. DOM output contains visible summaries and selected values. Users can inspect any data delivered to their browsers. Keep provider credentials, authorization and data entitlements on the server.

## Verify

| Command | What it exercises |
| --- | --- |
| `npm run check` | Core tests, strict TypeScript consumer and installed Google Chrome |
| `npm run browser:all` | Chrome, Firefox and WebKit. Install the last two once with `npx playwright-core install firefox webkit`. |
| `npm run bench` | Median and p95 CPU timings using repeated batches |
| `npm run memory` | Accelerated Node heap check at capacity |
| `npm run memory:browser` | Five-minute Chrome profile. Set `PROFILE` to a JSON output path and `ROUNDS` to the number of ten-second intervals. |
| `npm run offline` | Rebuild `MyChart-phone.html` with the same simulator and a local timer |

## Mobile testing

The address `127.0.0.1` always points to the device opening it. To test a WebSocket connection from a phone, connect both devices to the same trusted private Wi-Fi.

1. Keep `npm start` running. If the server chose a different port, set `PORT` in the second terminal to match it.
2. Run `node test/phone.mjs PC_IPV4 PHONE_IPV4` in the second terminal. Replace both placeholders with the devices’ Wi-Fi addresses.
3. Open the full temporary URL printed by the helper on the phone. The page tracks price changes, tap, pan, pinch, rotation and reconnect.

The helper accepts a random link from the specified phone address for 15 minutes. It reports completed check names. The address filter cannot authenticate a device. Use the [offline demo](MyChart-phone.html) on shared networks.
