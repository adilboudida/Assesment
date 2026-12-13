import test from 'node:test'
import assert from 'node:assert/strict'
import { Store, View, echo, scale, ticks, windowInfo, previousComplete } from '../src/core.js'
import { createMarket } from '../demo/market.js'
import { layout, priceLabels } from '../src/render.js'
const row = (i, revision = 1) => ({
  time: i * 60,
  open: i + 1,
  high: i + 4,
  low: i,
  close: i + 2,
  revision,
})
const rows = (n) => Array.from({ length: n }, (_, i) => row(i))
test('price labels prioritize the cursor over the live quote and nearby grid ticks', () => {
  const s = new Store()
  s.history([{ time: 60, low: 95, high: 105, open: 98, close: 100 }])
  const g = layout(s, new View(), 390, 380, 2)
  const center = g.y.map(100)
  assert.ok(g.grid.some((tick) => Math.abs(tick.py - center) < 1))
  const live = priceLabels(g)
  assert.equal(live.filter((tag) => tag.value === 100).length, 1)
  assert.ok(live[0].color)
  for (let y = 0; y <= g.height; y++) {
    const tags = priceLabels(g, y)
    assert.equal(tags[0].value, g.y.invert(y))
    const ordered = tags.sort((a, b) => a.py - b.py)
    for (let i = 1; i < ordered.length; i++) {
      assert.ok(ordered[i].py - ordered[i - 1].py >= 19)
    }
  }
  assert.deepEqual(priceLabels(g), live)
})
test('history deduplication and atomic invalid input', () => {
  const s = new Store()
  s.history([row(2), row(1, 2), row(1)])
  assert.throws(() => s.history([{ ...row(1), low: 20 }]))
  assert.throws(() => s.push({ ...row(1), time: 1 }))
  assert.deepEqual(
    s.raw.map((b) => b.revision),
    [2, 1]
  )
  assert.equal(s.push(row(1)), 'stale')
  assert.equal(s.push(row(2)), 'duplicate')
  assert.equal(s.push({ ...row(2), close: 2 }), 'conflict')
  assert.equal(s.push(row(2, 2)), 'replace')
})
test('repairs and corrections recompute extremes', () => {
  const s = new Store()
  s.setFrame(300)
  s.history([row(0), row(2), row(3), row(4), row(5)])
  assert.equal(s.coverage(s.bars[0]).missing, 1)
  assert.equal(s.coverage(s.bars[1]).missing, 0)
  assert.equal(s.push({ ...row(1), high: 70 }), 'backfill')
  assert.equal(s.bars[0].high, 70)
  assert.equal(s.push(row(1, 2)), 'correction')
  assert.deepEqual(s.bars[0], {
    time: 0,
    open: 1,
    close: 6,
    high: 8,
    low: 0,
    count: 5,
    repaired: true,
    corrected: true,
  })
})
test('bounded eviction preserves grouped bars', () => {
  const s = new Store(60, 9)
  s.setFrame(300)
  for (let i = 0; i < 120; i++) {
    s.push(row(i))
    const ref = new Store()
    ref.history(s.raw)
    ref.setFrame(300)
    assert.deepEqual(s.bars, ref.bars)
  }
  assert.equal(s.push(row(2)), 'expired')
  assert.equal(s.raw.length, 9)
})
test('zoom anchor and detached live updates', () => {
  const v = new View(),
    s = new Store()
  s.history(rows(500))
  const before = layout(s, v, 900, 400, 2)
  v.move(s, 0, 0.6, 0.4)
  const after = layout(s, v, 900, 400, 2)
  assert.equal(after.x.invert(after.width * 0.4), before.x.invert(before.width * 0.4))
  s.push(row(500))
  v.sync(s)
  assert.equal(v.end, after.right)
  const f = scale(-3, 5, 400, 0)
  assert.equal(f.invert(f.map(2)), 2)
})
test('echo excludes overlaps and missing observations', () => {
  const s = new Store()
  s.history(rows(100))
  const r = echo(s, 99 * 60)
  assert.equal(r.matches.length, 3)
  for (const m of r.matches) {
    assert.ok(m.time + 16 * 60 < r.start)
    assert.ok(r.matches.every((x) => x === m || Math.abs(x.time - m.time) >= 17 * 60))
  }
  s.history(rows(100).filter((b) => b.time !== 92 * 60))
  assert.equal(echo(s, 99 * 60), null)
})

test('native and grouped views agree through changes, eviction and repairs', () => {
  const s = new Store(60, 50)
  s.history(rows(50).filter((b) => b.time !== 10 * 60))
  for (const frame of [300, 60, 900, 60, 300]) {
    s.setFrame(frame)
    for (const b of [row(10), row(20, 2), row(50), row(51), row(52)]) {
      s.push(b)
      const ref = new Store()
      ref.history(s.raw)
      ref.setFrame(frame)
      const values = (store) =>
        store.bars.map(({ time, open, high, low, close, count }) => [
          time,
          open,
          high,
          low,
          close,
          count,
        ])
      assert.deepEqual(values(s), values(ref))
    }
  }
  assert.ok(s.bars.some((b) => b.repaired))
  assert.ok(s.bars.some((b) => b.corrected))
})

test('echo ranking agrees with an exhaustive reference including ties and gaps', () => {
  for (const frame of [60, 300]) {
    const s = new Store()
    s.setFrame(frame)
    const data = rows(1200).filter((_, i) => ![79, 80, 81, 305, 600, 770].includes(i))
    s.history(
      data.map((b) => {
        const close = 100 + Math.sin(b.time / 600)
        return { ...b, open: 100, high: 102, low: 0, close: b.time === 960 * 60 ? 0 : close }
      })
    )
    const bars = s.bars
    for (const end of [100, 150, 201, bars.length - 1]) {
      const target = bars.slice(end - 11, end + 1)
      const valid = (window) =>
        window.every(
          (b, i) => b.close > 0 && b.time === window[0].time + i * frame && b.count === frame / 60
        )
      const result = echo(s, bars[end].time)
      if (!valid(target)) {
        assert.equal(result, null)
        continue
      }
      const path = (w) => w.slice(0, 12).map((b) => 100 * (b.close / w[0].close - 1))
      const candidates = []
      for (let i = 0; i + 17 <= end - 11; i++) {
        const window = bars.slice(i, i + 17)
        if (!valid(window)) continue
        const distance = path(window).reduce((sum, p, k) => sum + (p - path(target)[k]) ** 2, 0)
        candidates.push({ i, error: Math.sqrt(distance / 12) })
      }
      const expected = []
      for (const m of candidates.sort((a, b) => a.error - b.error)) {
        if (expected.every((x) => Math.abs(m.i - x.i) >= 17)) expected.push(m)
        if (expected.length === 3) break
      }
      assert.deepEqual(
        result.matches.map(({ i, error }) => ({ i, error })),
        expected
      )
    }
  }
  const s = new Store()
  s.history(rows(100).map((b) => ({ ...b, open: 1, low: 1, high: 1, close: 1 })))
  assert.deepEqual(
    echo(s, 99 * 60).matches.map((m) => m.i),
    [0, 17, 34]
  )
})

test('focused comparison stays in view while the feed advances', () => {
  const s = new Store(),
    v = new View()
  s.history(rows(500))
  v.focus(s, 60 * 100, 17)
  const first = layout(s, v, 600, 400, 2)
  assert.ok(first.left < 60 * 100 && first.right > 60 * 116)
  s.push(row(500))
  const second = layout(s, v, 375, 200, 2)
  assert.equal(second.right, first.right)
  assert.equal(second.left, first.left)
})

test('portrait live candles stay legible and rotation preserves manual zoom', () => {
  const s = new Store(),
    v = new View()
  s.history(rows(500))
  for (const width of [305, 344, 367, 394, 538]) {
    const g = layout(s, v, width, 380, 2)
    assert.ok(g.pitch >= 8.25)
    assert.equal(g.inset, 72)
    assert.equal(g.bars.at(-1).time, 499 * 60)
  }
  layout(s, v, 824, 230, 2)
  assert.equal(v.span, 90)
  v.move(s, -0.2, 0.5)
  const right = v.end
  layout(s, v, 367, 380, 2)
  assert.equal(v.span, 45)
  assert.equal(v.end, right)
})

test('timeframe switch shows history when the old center predates the first candle', () => {
  const s = new Store(),
    v = new View()
  s.history(rows(3600))
  v.setTimeframe(s, 3600)
  layout(s, v, 900, 400, 2)
  v.move(s, 0, 1.8)
  assert.ok(v.end - (v.span * s.frame) / 2 < s.bars[0].time)
  v.setTimeframe(s, 60)
  const g = layout(s, v, 900, 400, 2)
  assert.equal(g.bars[0].time, 0)
  assert.ok(g.bars.length >= 160)
  assert.equal(v.follow, false)
  v.move(s, 6)
  const center = v.end - (v.span * s.frame) / 2
  v.setTimeframe(s, 300)
  assert.equal(v.end - (v.span * s.frame) / 2, center)
})

test('a short detached series stays fixed and price ticks respect display precision', () => {
  const s = new Store(),
    v = new View()
  s.history(rows(6))
  v.sync(s)
  v.move(s, 0, 0.9)
  const right = v.end
  for (let i = 6; i < 20; i++) {
    s.push(row(i))
    v.sync(s)
  }
  assert.equal(v.end, right)
  const labels = ticks(19.98, 20.02, 10, 0.01).map((p) => p.toFixed(2))
  assert.ok(labels.length >= 3)
  assert.equal(new Set(labels).size, labels.length)
})

test('visible coverage counts whole gaps, incomplete groups and repairs in base intervals', () => {
  const s = new Store()
  const view = new View()
  const summary = () => layout(s, view, 900, 400, 2).integrity
  assert.equal(summary().expected, 0)
  s.history([row(0), row(2), row(3), row(4), row(10), row(11)])
  s.setFrame(300)
  assert.deepEqual(summary(), { expected: 12, received: 6, missing: 6, backfilled: 0, corrected: 0 })
  assert.equal(s.coverage(s.bars.at(-1)).partial, true)
  assert.equal(s.coverage(s.bars.at(-1)).missing, 0)
  assert.equal(s.integrity(300, 600, s.visible(300, 600)).missing, 5)
  s.push(row(1))
  s.push(row(3, 2))
  s.push(row(4, 2))
  assert.deepEqual(summary(), { expected: 12, received: 7, missing: 5, backfilled: 1, corrected: 1 })
  s.setFrame(60)
  assert.equal(summary().corrected, 2)
  assert.equal(summary().missing, 5)
})

test('provisional prices draw immediately but cannot qualify as a target or outcome', () => {
  const s = new Store()
  s.history(rows(29))
  assert.equal(echo(s, 28 * 60).eligible, 1)
  s.push({ ...row(16, 2), final: false })
  const incomplete = echo(s, 28 * 60)
  assert.equal(incomplete.eligible, 0)
  assert.equal(incomplete.excluded, 1)
  assert.equal(incomplete.matches.length, 0)
  assert.equal(s.push(row(16, 2)), 'conflict')
  s.push(row(16, 3))
  assert.equal(echo(s, 28 * 60).eligible, 1)
  s.push({ ...row(29), final: false })
  assert.equal(s.visible(29 * 60, 30 * 60)[0].partial, true)
  assert.equal(echo(s, 29 * 60), null)
  assert.equal(windowInfo(s, 29 * 60).at(-1).status, 'forming')
  assert.equal(previousComplete(s, 29 * 60), 28 * 60)
  s.setFrame(300)
  assert.equal(s.coverage(s.bars.at(-1)).partial, true)
  assert.equal(s.push(row(29, 2)), 'replace')
  assert.equal(s.coverage(s.bars.at(-1)).partial, false)
  assert.equal(s.raw.length, 30)
  assert.throws(() => s.push({ ...row(30), final: 'yes' }), RangeError)
})

test('analysis explains missing slots and finds the nearest earlier uninterrupted window', () => {
  const s = new Store()
  s.history(rows(160).filter((b) => b.time !== 152 * 60))
  assert.equal(windowInfo(s, 159 * 60).find((b) => b.status === 'missing').time, 152 * 60)
  assert.equal(previousComplete(s, 159 * 60), 151 * 60)
  assert.equal(previousComplete(s, 11 * 60), null)
  s.setFrame(300)
  const slot = windowInfo(s, 155 * 60).at(-2)
  assert.deepEqual(slot, { time: 150 * 60, status: 'missing', received: 4, expected: 5 })
  assert.equal(previousComplete(s, 155 * 60), 145 * 60)
  assert.equal(echo(s, 155 * 60), null)
  s.push(row(152))
  assert.ok(echo(s, 155 * 60))
  assert.equal(
    windowInfo(s, 155 * 60).every((b) => b.status === 'complete'),
    true
  )
})

test('simulator replay closes the same candle and detects a new server generation', () => {
  const now = 1800000000000
  const feed = createMarket(now)
  const { stream, rows: initial } = feed.snapshot(0)
  const s = new Store()
  s.history(initial)
  const open = feed.tick()
  assert.equal(open.final, false)
  assert.equal(s.push(open), 'append')
  const close = feed.tick()
  assert.equal(close.time, open.time)
  assert.equal(close.open, open.open)
  assert.ok(close.high >= open.high && close.low <= open.low && close.final)
  const replay = feed.snapshot(open.time, stream)
  assert.equal(replay.reset, false)
  assert.equal(s.push(replay.rows.at(-1)), 'replace')
  assert.equal(s.push(open), 'stale')
  assert.equal(s.push(close), 'duplicate')
  assert.equal(feed.snapshot(initial[0].time - 60, stream).reset, true)
  assert.equal(createMarket(now + 60000).snapshot(open.time, stream).reset, true)
})

test('mixed out-of-order writes converge to the same OHLC values as a sorted reference', () => {
  const s = new Store(60, 80),
    reference = new Map()
  let seed = 29
  const next = (n) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n
  for (let i = 0; i < 1200; i++) {
    const id = Math.max(0, Math.floor(i / 3) - next(110))
    const bar = { ...row(id, next(7)), high: id + 4 + next(15) }
    s.push(bar)
    if ((reference.get(id)?.revision ?? -1) < bar.revision) reference.set(id, bar)
    if (i % 30 !== 0) continue
    const expected = [...reference.values()].sort((a, b) => a.time - b.time).slice(-80)
    assert.deepEqual(
      s.raw.map(({ time, high, revision }) => [time, high, revision]),
      expected.map((b) => [b.time, b.high, b.revision])
    )
    const groups = new Map()
    for (const b of expected) {
      const time = Math.floor(b.time / s.frame) * s.frame
      const g = groups.get(time) ?? { time, open: b.open, high: b.high, low: b.low, count: 0 }
      g.high = Math.max(g.high, b.high)
      g.low = Math.min(g.low, b.low)
      g.close = b.close
      g.count++
      groups.set(time, g)
    }
    assert.deepEqual(
      s.bars.map(({ time, open, high, low, close, count }) => ({ time, open, high, low, close, count })),
      [...groups.values()]
    )
    s.setFrame([60, 300, 900, 3600][next(4)])
  }
})
