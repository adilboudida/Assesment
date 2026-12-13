# MyChart system design

**One chart instance owns one symbol.** A host application supplies historical candles and live revisions. MyChart maintains a bounded time series, derives the selected timeframe and draws the visible window. The same completeness rules determine what the user sees and which historical comparisons qualify.

The target workload is about one snapshot per second per symbol, plus bursts during reconnects. The library runs on the browser's main thread with no runtime dependencies. The included Node.js server streams synthetic BTC/USD prices for the demo.

## 1. Components and ownership

Each chart has one writer. The host delivers snapshots in arrival order, and the store resolves revisions before rendering. A second chart can share the host's feed while keeping its own history, timeframe and viewport.

```mermaid
flowchart TB
    Live["WebSocket feed<br/>History and live prices"] --> Host
    Offline["Offline simulator<br/>Local timer"] -.-> Host
    Host["Host application<br/>Reconnect and replay"]
    Host -->|setData and update| API
    API -.->|Selection and metrics| Host
    Input["Touch, mouse, keyboard<br/>and resize events"] --> API
    API["Chart API · index.js<br/>Input and frame scheduling"]

    subgraph Core["Portable core · core.js"]
        Store["Candle store<br/>Revisions and grouping"]
        View["Viewport<br/>Pan, zoom and scales"]
        Analysis["Integrity and Pattern Echo<br/>Gap checks and matching"]
        Store --> Analysis
    end
    API --> Store
    API --> View
    Store --> Render
    View --> Render
    Analysis --> Render
    Render["Renderer · render.js<br/>Visible range only"]
    Render --> Base["Base canvas<br/>Candles, grid and highlights"]
    Render --> Overlay["Overlay canvas<br/>Crosshair, prices and OHLC"]

    classDef adapter fill:#fff4c6,stroke:#a37c00,color:#735600
    classDef engine fill:#e2f5f1,stroke:#008270,color:#064e43
    class API,Render adapter
    class Store,View,Analysis engine
```

| Component | State and responsibility |
| --- | --- |
| [Demo server](server.js) and [market](demo/market.js) | A shared simulation clock, stream ID and up to 7,200 in-memory observations. The server sends history on connection and broadcasts one snapshot each second. |
| [Host application](demo/main.js) | The socket, retry timer, replay cursor, recent observations for Feed lab, selected comparison endpoint and results panel. The [offline adapter](demo/offline.js) uses the same market generator. |
| [Browser adapter](src/index.js) | The public chart handle, canvas elements, observers, active pointers, selection timestamps, cached geometry and pending animation frame. |
| [Portable core](src/core.js) | The ordered store, grouped candles, viewport state, coordinate transforms, coverage and historical search. It runs in Node without a DOM. |
| [Renderer](src/render.js) | Visible geometry, tick placement, price label priority and Canvas commands. Layout reads the store and synchronizes the viewport. |

The host calls `createChart(host, options)`, loads history with `setData(rows)` and applies snapshots through `update(row)`. When switching symbols, the host must stop forwarding events for the previous subscription before replacing the series. The [public types](src/index.d.ts) and [consumer example](test/consumer.ts) define the integration boundary.

## 2. Data model and consistency

A snapshot carries the full open, high, low and close for one interval. For example, the following record opens the 10:00 UTC candle on 1 January 2026.

```json
{
  "time": 1767261600,
  "open": 101,
  "high": 104,
  "low": 100,
  "close": 103,
  "revision": 1,
  "final": false
}
```

`time` is the interval start in Unix seconds. It must align to the configured base interval, which defaults to 60 seconds. Prices must be finite, and the high and low must enclose the open and close. A missing `revision` defaults to zero. A missing `final` defaults to true. A producer must increase the revision to change a price or finalize a candle.

**History replacement is atomic for validation errors.** The store validates and copies the input into a temporary map, keeps the highest revision per timestamp, sorts by time and retains the newest 100,000 rows by default. A malformed row leaves the prior series intact. For a replay, each `update` commits individually.

| Incoming observation | Result | Effect on stored data |
| --- | --- | --- |
| New timestamp beyond the latest | `append` | Extend history and evict the oldest row if necessary |
| Missing timestamp before a newer row | `backfill` | Insert in order and mark the repair |
| Higher revision at an existing timestamp | `replace` for the newest row, `correction` for an older row | Replace the entire observation |
| Equal revision | `duplicate` for identical fields, `conflict` for divergent fields | Keep the first observation |
| Lower revision or a timestamp preceding a full buffer | `stale` or `expired` | Ignore the write |

This makes repeated delivery safe. A conflicting tie still depends on arrival order. A production host should record conflicts and request authoritative data when they occur.

### Worked example · one missing minute

A five-minute candle at 10:00 groups the half-open interval `[10:00, 10:05)`. The bucket start is `floor(time / 300) × 300`. The group uses the earliest open, maximum high, minimum low and latest close in timestamp order. Assume the other eleven candles in the comparison are complete and all closes are positive.

| Event in UTC | Received / expected so far | High | Comparison ending at 10:00 |
| --- | ---: | ---: | --- |
| 10:00 and 10:01 close | 2 / 2 | 104 | Still forming |
| 10:03 and 10:04 close, with 10:02 absent | 4 / 5 | 106 | Blocked by the missing minute |
| 10:02 arrives late with high 109 | 5 / 5 | 109 | Eligible again |
| The same 10:02 revision arrives again | 5 / 5 | 109 | Unchanged |
| A newer 10:02 revision lowers its high to 104 | 5 / 5 | 106 | Eligible, marked corrected |

The last row explains why a correction rebuilds the affected group from its source minutes. Incrementally taking the maximum of the old high and the new value would leave a false high of 109. Eviction also refreshes the group that lost its oldest observation.

## 3. Live delivery and recovery

```mermaid
sequenceDiagram
    participant S as Demo server
    participant H as Host
    participant C as Chart
    H->>S: Connect with since=0
    S-->>H: Stream ID, reset=true, history
    H->>C: setData(rows)
    S-->>H: Forming candle at T, revision 1
    H->>C: update(row)
    C-->>H: append
    Note over S,H: Connection drops before the close
    H->>S: Reconnect with stream ID and since=T
    alt Same stream and cursor retained
        S-->>H: Overlapping history including final T and newer bars
        loop Each replayed snapshot
            H->>C: update(row)
            C-->>H: Merge status
        end
    else New stream or cursor outside retention
        S-->>H: New baseline with reset=true
        H->>C: setData(rows)
    end
```

The first message and subsequent updates share one WebSocket. Each simulated minute has a forming revision followed one second later by a closing revision. The [transport](demo/transport.js) sends the last observed timestamp and stream ID on reconnect.

- **Overlap** starts 120 simulated minutes before the cursor, subject to retention. This recovers a missed close even when the timestamp has already been seen. The demo counts only appends and backfills as restored bars.
- **Reset** replaces the series, clears the old selection and recent cache, and restores live following. The stream ID prevents a restarted simulation from mixing unrelated prices at overlapping timestamps.
- **Retry** starts at 500 ms and doubles up to 8 seconds. A received message resets the delay. Manual disconnect suspends retries. The host ignores callbacks from superseded sockets.
- **Backpressure** is bounded in the demo by terminating a connection if its outgoing buffer exceeds 1,000,000 bytes at a broadcast check. A reconnect then uses the normal recovery path.

## 4. Interaction and rendering

The viewport stores an end time, a span in displayed intervals and a follow flag. With plot width `W` and visible time bounds `L` and `R`, the horizontal transform is `x(t) = W × (t − L) / (R − L)`. Inverting it gives the timestamp under a pointer. Equal durations occupy equal space, including intervals with no observation.

**Following live.** Layout targets 8.25 CSS pixels per slot at chart widths up to 540 px and 7.5 on wider charts, clamped to 12–90 slots. The price scale fits visible highs and lows with padding, including a minimum range for flat prices. The newest price marker appears only while its candle is visible.

**Reviewing history.** Panning, zooming, keyboard navigation and focusing a match detach the view. Updates continue to merge. A zoom holds the timestamp under the pointer or pinch midpoint where history limits allow. A timeframe change preserves the historical center when possible. Rotation retains the manual span. `reset()` resumes following.

**Painting.** The adapter applies data changes synchronously and schedules at most one pending `requestAnimationFrame`. A burst can therefore produce many merge results and one paint. The renderer finds the visible slice by binary search and includes partially visible edge candles.

| Layer | Contents | When it redraws |
| --- | --- | --- |
| Base canvas | Grid, time labels, candles, missing slots, comparison bands and live price line | Data, viewport, size or annotation changes |
| Transparent canvas | Crosshair, price labels and OHLC readout | Pointer inspection and every base repaint |

A tap stores the candle timestamp so its marker follows the candle as the feed moves. The inspection strip keeps the plot clear except in embeds shorter than 150 CSS pixels. Vertical swipes can scroll the page. Resizing updates both backing buffers at device pixel ratio and repaints immediately after initialization to avoid a blank frame.

## 5. Analysis built on the same data

**Integrity.** Coverage divides received base observations by expected observations through the latest known timestamp. It includes completely empty slots and omissions inside a group. The 2 / 2 row in the example shows why 100% coverage can coexist with a forming candle. Backfill and correction counts describe affected displayed candles. Hiding the annotations leaves the data rules intact.

**Pattern echo.** The default target ends on the penultimate stored candle. An explicit selection gives the interval start of the final candle in the target.

1. Require 12 consecutive, complete candles with positive closes. `windowInfo()` explains missing, forming, out-of-range or nonpositive slots. `previousComplete()` finds an earlier eligible endpoint.
2. Rebase each close to percentage change from the first close. Rank earlier paths by root mean square distance in percentage points. The scale retains differences in move size.
3. Require the entire historical sample, including five subsequent candles, to be complete and strictly earlier than the target. Only the first 12 closes contribute to the score. The outcome measures the percentage change from close 12 to close 17.
4. Select up to three matches greedily. After each selection, exclude every overlapping 17-candle sample. Exact ties favor the earliest one. `focusMatch(index)` shows the original candles and outcomes for inspection.

`compare()` returns a snapshot. The host refreshes it on relevant changes, including repairs and completion of a pinned candle. An invalid target returns `null`. A valid target can have zero qualifying matches. Non-overlap reduces repeated use of the same event. The results establish neither independence nor predictive value.

## 6. Cost and verification

Let `n` be retained source rows, `v` visible time slots and `k` source rows in one grouped candle.

| Work | Cost and design choice |
| --- | --- |
| Load `m` history rows | O(m log m) worst case, with temporary O(m) storage before the retention limit applies |
| Merge a revision | O(log n) lookup plus O(k) to rebuild an affected larger bucket. At the native interval the plotted array is the source array. |
| Insert or evict | O(n) worst case for array shifts. Sorted arrays keep historical range queries and late writes straightforward. |
| Change timeframe | O(n) to rebuild larger groups from the retained source rows |
| Layout and draw | O(log n + v) for visible data and gap traversal. Manual zoom caps the span at 1,600 intervals. Canvas memory also scales with pixel area. |
| Search | O(n) for fixed window sizes and three minimum scans. The temporary score buffer uses eight bytes per candidate start. Search stays off the hover path. |

In the [local benchmark](test/bench.js) with 100,000 observations, median append time at capacity was 0.165 ms and median comparison time was 2.091 ms. These CPU measurements exclude browser compositing and network latency. With larger workloads, measure frame delays before moving search to a worker or changing the store.

**Resource ownership.** The host cancels its reconnect timer and closes the socket. `destroy()` aborts the chart's input listeners, disconnects its observer, cancels queued work, clears retained data and releases both canvases. Repeated destruction is safe.

The [Chrome profile](browser-profile.json) recorded 60,000 updates and 600 short-lived instances over five minutes. DOM nodes, listeners and canvases returned to baseline after teardown. The demo gained 150 bars and the final JavaScript heap was 0.53 MiB above the initial sample. This test does not establish long-term GPU memory behavior. See [test results and device coverage](ASSESSMENT.md).

## 7. Integration boundaries and future work

- **Feed reliability.** A correction older than the replay overlap can go unnoticed. A production provider could return a history checkpoint with a sequence number, replay later events in order and issue a fresh checkpoint if the cursor expires. A session calendar would distinguish scheduled closures from outages.
- **Data access.** Raw history stays inside the instance. The host exposes visible summaries, selected values and comparison paths. Browser users can inspect delivered prices. Provider credentials, entitlement checks and limits on delivered history belong on the server.
- **Flutter port.** Reproduce the [core tests](test/core.test.js) in Dart first. Preserve timestamp units, revision rules, grouping, viewport transforms and search results. Map browser events to native gestures, replace Canvas drawing with painters and bind cleanup to widget disposal. The current implementation ships for the web.

[Integration guide](README.md) · [Product research and alternatives](RESEARCH.md) · [Browser tests](test/browser.js) · [Reconnect tests](test/streaming.js)
