# Product decisions before implementation

This is a workflow comparison of published documentation, not a head-to-head speed test.

| Reference | Useful interaction or constraint | Decision |
|---|---|---|
| [TradingView](https://www.tradingview.com/support/solutions/43000517006-bar-pattern-drawing-tool/) | Copy and move bars for comparison. Finding examples manually can favor memorable outcomes. | Search earlier windows automatically and show the subsequent moves of several independent matches. |
| [Lightweight Charts](https://tradingview.github.io/lightweight-charts/docs/release-notes) | Historical writes near whitespace have needed special handling. | Key by UTC time and revision. Test inserting holes and changing prior buckets. |
| [Highcharts Stock](https://api.highcharts.com/highstock/plotOptions.candlestick.dataGrouping) | OHLC grouping preserves extremes. | Explicit timeframe controls grouping. Zoom never silently changes a candle's meaning. |
| [amCharts](https://www.amcharts.com/docs/v5/charts/xy-chart/axes/gapless-date-axis/) | Removing empty periods saves space. | For a continuous feed it can hide outages. Preserve elapsed time and flag incomplete buckets. |
| [ECharts](https://echarts.apache.org/en/option.html#dataZoom) | Inside zoom and slider controls | Direct manipulation plus reset. A second navigator costs vertical space on phones. |
| [uPlot](https://github.com/leeoniya/uPlot) | Lean Canvas drawing and explicit performance measurements | Limit visible work and measure ingestion separately from drawing. |
| [D3](https://d3js.org/d3-zoom) | Invertible transforms | Keep zoom anchored at the pointer using pure scale functions. |

## Two workflows to prioritize

1. Integrity lens. An empty slot alone cannot distinguish missing source bars inside a populated five-minute candle. Show coverage, backfills and revisions at the same position as the price. Do not infer outage cause or treat future slots as missing.
2. Echo. Select a window endpoint, compare the preceding 12 closes with earlier disjoint samples and inspect five-bar outcomes. Reject any candidate crossing missing data and reserve its follow-up period before the target starts. Show dates and errors so a weak match can be recognized. Similarity is descriptive and subject to selection bias.

These choices target friction in the cited workflows. They do not claim no community scripts or competitors offer similar capabilities. Leave indicators, drawings and order entry to later versions.

## Assessment follow-up

The case for these features rests on how they work together. The built-in [TradingView Bars Pattern tool](https://www.tradingview.com/support/solutions/43000517006-bar-pattern-drawing-tool/) supports manual overlays. Historical matching also exists in community tools such as [Pattern Analog Projection](https://www.tradingview.com/script/kMVtQIrz-Pattern-Analog-Projection/). Likewise, [TradingView Advanced Charts documents gap handling](https://tradingview.com/charting-library-docs/latest/connecting_data/Datafeed-Issues/). Matching by itself and leaving empty slots are familiar techniques.

Strata lets a reviewer pick a historical endpoint, trace an individual match to its actual candles and check whether missing source bars invalidate a comparison. The coverage calculation that marks an incomplete five-minute candle also excludes that window from search, including gaps in the five-bar outcome. Backfill triggers a fresh search. A corrected bar may still qualify if it is complete. This makes it possible to audit the underlying observations instead of relying on a similarity score alone.

The costs are explicit. Twelve closes and five follow-up bars are fixed demonstration choices. Percentage-point distance preserves move size, so a small move and a much larger one with the same shape can score differently. Choosing disjoint samples reduces reuse of the same events, but does not guarantee statistical independence. No comparative user study or competitor speed ranking is claimed.

## What changed during testing

- The first comparison table showed outcomes but required manual panning to check each result. Selecting a timestamp now centers the corresponding candles and separates the 12-bar match from the next five bars. This makes a large move easy to inspect in context.
- The first search sorted all eligible windows. Only three matches are shown, so three scans of the score buffer are enough. A reference test checks the results against exhaustive sorting, including ties and incomplete intervals. In local runs on Node 25, the 100,000-candle comparison took about 19 ms before the change and 8–10 ms afterwards. Timing varies by machine and workload.
- Keeping a second array of candle objects at the native timeframe duplicated the price history. The native view now reads the ordered snapshots directly. Only grouped views allocate aggregate candles. An accelerated run with 20,000 further appends held 100,000 snapshots and measured roughly 8.6 MiB of Node heap above baseline after collection. This sample uses small synthetic prices and excludes Canvas and the host application.
- A skipped snapshot used to be immediately eligible for repair. Until a newer timestamp arrives that operation is an append. The demo now waits for evidence of a gap before enabling backfill.
- The browser pixel check sometimes read the empty chart before the initial history was painted. It now waits for visible candles. A separate test checks that resize repaints synchronously and that repeated destruction cancels pending work.
