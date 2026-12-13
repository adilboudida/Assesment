# Strata

A single-series Canvas candlestick library with a local streaming playground. Modern browsers, ES modules, no build step. The library in src has no external imports beyond its own modules. TypeScript declarations are included.

## Run locally

Use Node 22 or later. Run npm ci once after checkout, then npm start and open http://127.0.0.1:4173. The server binds to loopback. The demo uses ws for a synthetic BTC/USD feed. One event every second advances simulated time by one minute. All times are UTC. The data is fictional.

### Try the demo

In live mode the chart adapts to its container, targeting 7.5 CSS pixels per candle up to 90 slots. Use pinch or wheel to see more history. Zoom and pan detach the viewport, preserving the chosen span across rotation. **Go live** restores automatic fitting. A fixed strip above the plot shows the rightmost visible candle or the candle under inspection. Very short embeds below 150 pixels retain a floating tooltip.

1. Pick a timestamp in Pattern Echo. Blue marks the historical match and teal marks the next five candles. Use **Back to selection** to inspect the original 12 candles, then **Go live** to resume following the feed.
2. Select **Skip next bar**. Once a newer candle arrives, inspect the amber gap, then select **Backfill**. Switch to 5m to inspect coverage within each grouped candle.
3. Use **Correct past bar** to change an earlier high. Disconnect for a few seconds and reconnect. The log reports the replay size and how many snapshots restored data.

The simulator deliberately omits two bars near the end of the initial history. At 5m, 15m or 1h, the gap can fall inside the last twelve candles. To try Pattern Echo immediately, select an endpoint before the incomplete group. For a full twelve-hour comparison there must be enough earlier history for a separate 17-hour sample.

### Verify

| Command | Scope |
| --- | --- |
| `npm test` | Data, scaling, view state and Pattern Echo against a reference search |
| `npm run browser` | Installed Chrome, using a temporary loopback port |
| `npm run browser:all` | Chrome, Firefox and WebKit. Install the two extra engines once with `npx playwright-core install firefox webkit` |
| `npm run bench` | Local CPU timings for ingestion, layout and comparison |
| `npm run memory` | Node heap samples after forced GC, with 100,000 retained candles and 20,000 more updates |
| `npm run memory:browser` | Five-minute Chrome profile with a live demo, a full chart and repeated mount and destroy cycles. Set PROFILE to a JSON file path for raw samples. ROUNDS sets the number of ten-second intervals. |
| `npx --yes --package=typescript@5.9.3 tsc --strict --noEmit --module nodenext --target es2022 test/consumer.ts` | Compile the public API example without adding a compiler to the project |

See [RESEARCH.md](RESEARCH.md) in the source project for product choices and references.

### Cable-free handset check

Open `Strata-phone.html` on the phone in a browser that runs local HTML. Rebuild it with `node test/phone.mjs`. This self-contained copy uses a timer for feed and replay, makes no network requests and keeps the score on the page. File previews that block JavaScript cannot run it.

For a WebSocket check on a trusted private Wi-Fi network, start the normal server on port 4173, then run `node test/phone.mjs PC_IPV4 PHONE_IPV4` with the two local addresses. Open the temporary URL only on the intended phone. The helper checks the source address and a random link, serves the chart in memory, and prints completed check names. It expires after 15 minutes or can be stopped with Ctrl+C. It uses plain HTTP. The address filter cannot authenticate a phone model. Use the offline copy on shared or isolated networks.

Both versions show six checks. Wait for a price update, tap a candle near the middle, drag horizontally, spread two fingers on the chart, rotate the phone with auto-rotate enabled, and disconnect and reconnect in Feed lab. Check the chart visually as well. A passing counter alone cannot establish gesture quality or real-device coverage.

## Embed

Serve src alongside your page or install this directory as a local package. Give the host a definite height. Import createChart from strata-canvas when using a bundler.

```html
<div id="market" style="height:420px"></div>
<script type="module">
  import {createChart} from './src/index.js'
  const chart = createChart(document.querySelector('#market'), {
    interval: 60, capacity: 100000, precision: 2,
    onSelect: time => console.log(chart.compare(time))
  })
  chart.setData([{time: 600, open: 10, high: 12, low: 9, close: 11}])
  chart.update({time: 660, open: 11, high: 13, low: 10, close: 12, revision: 1})
  chart.update({time: 660, open: 11, high: 14, low: 10, close: 13, revision: 2})
  chart.setTimeframe(300)
  chart.setIntegrity(true)
  chart.resize()
  window.addEventListener('pagehide', () => chart.destroy(), {once:true})
</script>
```

Use one instance per symbol. setData replaces the series and returns to live view. Pass a new history to switch symbols. Connect your own socket in the host application and pass validated snapshots to update. The application owns transport, reconnect timers and symbol subscriptions. Close them when unmounting. Chart destruction disconnects its observer, aborts pointer and wheel listeners, cancels queued animation, clears storage and removes both canvases. ResizeObserver follows the container automatically. Explicit resize(w,h) overrides dimensions until the next host resize.

## Stream contract

- Supply full OHLC snapshots aligned to the base interval in UTC epoch seconds. The revision is a nonnegative integer per timestamp, default zero. For changing candles the producer must increment it. Bad inputs throw before mutating stored history.
- Highest revision wins. Ties retain the first snapshot. Live updates report duplicate for identical ties, conflict for divergent ties and stale for lower revisions. New data returns append or backfill. Higher revisions return replace for the latest bar and correction for older ones. A row older than a full buffer returns expired.
- The simulated socket initially sends history and reconnects with an overlapping replay from the last timestamp minus 120 minutes. A cursor outside server retention triggers a full reset. Disconnect pauses automatic retries for manual testing. Unexpected disconnects use exponential retry. In production request a consistent checkpoint and replay by sequence to cover corrections older than this demo overlap.
- Grouping uses integer multiples of the base seconds and epoch-aligned buckets. First open, max high, min low, last close. A gap stays empty. An amber dot indicates missing data within a group. Blue marks late insertion and purple marks revision of an older bar. Hover shows coverage. A partial last group ignores future slots. A series beginning mid-bucket has incomplete coverage. This assumes a continuous market and needs a session calendar for scheduled closures.
- Drag or zoom to detach from new events. reset() restores follow mode. Detached timeframe changes preserve the center where history permits. The last price marker appears only when the latest candle is visible. The render metric measures synchronous layout and Canvas calls, excluding browser composition and pattern search.

## Pattern echo

Click a candle or call compare(end) with a bucket start. Default end is the penultimate bar. The selected 12-close path is expressed as percent change from the first close. Search ranks earlier windows by root mean square difference in percentage points. Greedy selection keeps up to three disjoint 17-bar samples including five subsequent bars. Each outcome compares the fifth subsequent close with the match's final close. Only positive, structurally complete series qualify. Null indicates an invalid selection. An empty matches array means no usable earlier sample. Results are a snapshot. Recompute after relevant data changes. There is no statistical significance filter or prediction.

After `const result = chart.compare()`, call `chart.focusMatch(0)` to focus the first match and its outcome. Call `chart.focusMatch()` without an index to focus the original target. Both detach the view from live scrolling while updates continue. The method returns false if the requested window is unavailable. Changing timeframe or replacing history clears the comparison. Call `chart.reset()` to follow live data again.

## Porting and trade-offs

- core.js contains ordered data, aggregation, viewport state, scales and comparison math. Port these pure operations and the core tests first. render.js separates layout from Canvas calls. On Flutter use CustomPainter for the two drawing layers and gesture callbacks in place of index.js. No Flutter implementation is included.
- Sorted arrays keep reads simple. At the base interval the chart reads the ordered snapshots directly. Larger timeframes build a separate set of groups. Binary search locates buckets. Historical insertion and eviction can shift O(n) elements. Only touched groups are rebuilt on update. The view draws at most about 1,600 buckets. A second transparent surface lets the crosshair move without repainting candles.
- Comparison runs synchronously. A running count of consecutive complete bars screens windows, then three linear passes select non-overlapping matches. The temporary score buffer costs up to eight bytes per candidate. Avoid running a full search on pointer movement. For very frequent searches, move this work to a worker.
- History stays inside the instance. The demo keeps a bounded recent cache in module scope. No raw series is stored on DOM nodes or global properties. Browser users can inspect delivered data and network traffic. Enforce access and retention limits on the server. Never ship provider secrets.
- Browser automation covers desktop interaction, narrow layouts, touch gestures, replay, immediate repaint on resize and teardown. See [the assessment review](ASSESSMENT.md) in the source project for browser memory measurements, physical-device coverage and limitations.
