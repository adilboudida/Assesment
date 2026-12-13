// A reproducible continuous market. One snapshot per second, two snapshots
// per simulated minute. Only finalized candles participate in comparisons.
export function createMarket(now = Date.now()) {
  const stream = String(now)
  let seed = 419
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const history = []
  let time = Math.floor(now / 60000) * 60 - 3600 * 60
  let close = 67351
  function tick() {
    const last = history.at(-1)
    const opening = !last || last.final
    if (opening) time += 60
    const open = opening ? close : last.open
    close += 72 * (random() - 0.49) + 7 * Math.sin(time / 490)
    const bar = {
      time,
      open,
      close,
      high: Math.max(opening ? open : last.high, close + random() * 24),
      low: Math.min(opening ? open : last.low, close - random() * 24),
      revision: opening ? 1 : 2,
      final: !opening,
    }
    if (opening) history.push(bar)
    else history[history.length - 1] = bar
    if (history.length > 7200) history.shift()
    return bar
  }
  for (let i = 0; i < 7200; i++) tick()
  history.splice(-33, 2)
  function snapshot(since, previousStream) {
    // A server restart changes the data generation, even if timestamps overlap.
    const reset =
      previousStream !== stream ||
      !Number.isSafeInteger(since) ||
      since < history[0].time ||
      since > time
    const rows = reset ? history.slice() : history.filter((b) => b.time >= since - 120 * 60)
    return { stream, reset, rows }
  }
  return { tick, snapshot }
}
