# MyChart product research and decisions

The comparison uses published examples and reference documentation. The design question was how to inspect a price move when the feed itself may be unreliable. The interaction costs below are design judgments. [Performance measurements](ASSESSMENT.md) cover MyChart only.

| Reference | Useful interaction or constraint | Decision |
|---|---|---|
| [TradingView](https://www.tradingview.com/support/solutions/43000517006-bar-pattern-drawing-tool/) | Copy and move bars for comparison. Finding examples manually can favor memorable outcomes. | Search earlier windows automatically and show the subsequent moves of several non-overlapping matches. |
| [Lightweight Charts](https://tradingview.github.io/lightweight-charts/docs/release-notes) | Historical writes near whitespace have needed special handling. | Key by UTC time and revision. Test inserting holes and changing prior buckets. |
| [Highcharts Stock](https://api.highcharts.com/highstock/plotOptions.candlestick.dataGrouping) | OHLC grouping preserves extremes. | Explicit timeframe controls grouping. Zoom never silently changes a candle's meaning. |
| [amCharts](https://www.amcharts.com/docs/v5/charts/xy-chart/axes/gapless-date-axis/) | Removing empty periods saves space. | For a continuous feed it can hide outages. Preserve elapsed time and flag incomplete buckets. |
| [ECharts](https://echarts.apache.org/en/option.html#dataZoom) | Inside zoom and slider controls | Direct manipulation plus reset. A second navigator costs vertical space on phones. |
| [uPlot](https://github.com/leeoniya/uPlot) | Lean Canvas drawing and explicit performance measurements | Limit visible work and measure ingestion separately from drawing. |
| [D3](https://d3js.org/d3-zoom) | Invertible transforms | Keep zoom anchored at the pointer using pure scale functions. |

## Two workflows to prioritize

1. Integrity lens. An empty slot alone cannot distinguish missing source bars inside a populated five-minute candle. Show coverage, backfills and revisions at the same position as the price. Do not infer outage cause or treat future slots as missing.
2. Echo. Select a window endpoint, compare the preceding 12 closes with earlier disjoint samples and inspect five-bar outcomes. Reject any candidate crossing missing data and reserve its follow-up period before the target starts. Show dates and errors so a weak match can be recognized. Similarity is descriptive and subject to selection bias.

Indicators, drawing tools and order entry were left out. Each adds interaction modes, storage and controls without answering whether the underlying sample is complete.

## Where the two features work together

The case for these features rests on how they work together. The built-in [TradingView Bars Pattern tool](https://www.tradingview.com/support/solutions/43000517006-bar-pattern-drawing-tool/) supports manual overlays. Historical matching also exists in community tools such as [Pattern Analog Projection](https://www.tradingview.com/script/kMVtQIrz-Pattern-Analog-Projection/). Likewise, [TradingView Advanced Charts documents gap handling](https://tradingview.com/charting-library-docs/latest/connecting_data/Datafeed-Issues/). Matching by itself and leaving empty slots are familiar techniques.

Consider a five-minute candle with four source minutes. Its open and close might look ordinary even though the missing minute contained an extreme. MyChart shows the missing count at the candle, marks the affected slot in the 12-close comparison and names the timestamp. The user can inspect an earlier valid window immediately. Backfilling the gap reruns the comparison. A corrected candle remains eligible if complete, with its correction visible.

The same check applies to the five candles after each historical match. Showing a percentage outcome across a gap could hide an unobserved part of the move. Selecting a match opens the original candles with the comparison and outcome periods highlighted separately. The 12-slot strip explains the selected window, while the eligibility counts explain the size of the historical search.

The costs are explicit. Twelve closes and five follow-up bars are fixed demonstration choices. Percentage-point distance preserves move size, so a small move and a much larger one with the same shape can score differently. Choosing disjoint samples reduces reuse of the same events, but does not guarantee statistical independence. No comparative user study or competitor speed ranking is claimed.

## What changed during testing

- The first comparison table showed outcomes but required manual panning to check each result. Selecting a timestamp now centers the corresponding candles and separates the 12-bar match from the next five bars. This makes a large move easy to inspect in context.
- The first search sorted all eligible windows. Only three matches are shown, so three scans of the score buffer are enough. A reference test checks the results against exhaustive sorting, including ties and incomplete intervals.
- Keeping a second array of candle objects at the native timeframe duplicated the price history. The native view now reads the ordered snapshots directly. Only grouped views allocate aggregate candles. A ring buffer would make eviction cheaper but complicate late insertion. The measured append cost at the required cadence supports keeping sorted arrays.
- Fitting the same number of candles on every screen made portrait candles difficult to read. Live view now fits fewer observations on narrow screens. Once the user pans or zooms the selected span survives rotation. A fixed inspection strip costs some plot height and keeps candles visible under the cursor.
- A skipped snapshot used to be immediately eligible for repair. Until a newer timestamp arrives that operation is an append. The demo now waits for evidence of a gap before enabling backfill.
- The browser pixel check sometimes read the empty chart before the initial history was painted. It now waits for visible candles. A separate test checks that resize repaints synchronously and that repeated destruction cancels pending work.
