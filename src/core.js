export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
export const floorTime = (t, s) => Math.floor(t / s) * s

// First index at or after the timestamp, also the insertion point for a gap.
export function lower(rows, time) {
  let left = 0
  let right = rows.length
  while (left < right) {
    const mid = (left + right) >>> 1
    if (rows[mid].time < time) left = mid + 1
    else right = mid
  }
  return left
}

function clean({ time, open, high, low, close, revision = 0, final = true }, step) {
  if (
    !Number.isSafeInteger(time) ||
    time < 0 ||
    time > 8e12 ||
    time % step ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    typeof final !== 'boolean' ||
    ![open, high, low, close].every(Number.isFinite) ||
    high < Math.max(open, close) ||
    low > Math.min(open, close)
  )
    throw new RangeError('Invalid aligned OHLC snapshot')
  return { time, open, high, low, close, revision, count: 1, forming: !final }
}

export class Store {
  constructor(step = 60, limit = 100000) {
    if (!Number.isSafeInteger(step) || step < 1 || !Number.isSafeInteger(limit) || limit < 1)
      throw new RangeError('Invalid base interval or capacity')
    this.step = this.frame = step
    this.limit = limit
    this.raw = []
    this.bars = this.raw
  }
  history(rows) {
    const unique = new Map()
    for (const row of rows) {
      const b = clean(row, this.step)
      if ((unique.get(b.time)?.revision ?? -1) < b.revision) unique.set(b.time, b)
    }
    this.raw = Array.from(unique.values())
      .sort((a, b) => a.time - b.time)
      .slice(-this.limit)
    this.setFrame(this.frame)
  }
  setFrame(s) {
    if (!Number.isSafeInteger(s) || s < 1 || s % this.step) throw new RangeError('Invalid timeframe')
    this.frame = s
    // At native resolution the ordered snapshots are already the plotted bars.
    if (s === this.step) {
      this.bars = this.raw
      return
    }
    this.bars = []
    for (let i = 0; i < this.raw.length;) {
      const b = this.aggregate(i)
      this.bars.push(b)
      i += b.count
    }
  }
  aggregate(i) {
    const first = this.raw[i],
      time = floorTime(first.time, this.frame)
    const b = { time, open: first.open, low: first.low, high: first.high, count: 0 }
    for (; i < this.raw.length && this.raw[i].time < time + this.frame; i++) {
      const r = this.raw[i]
      b.low = Math.min(b.low, r.low)
      b.high = Math.max(b.high, r.high)
      b.close = r.close
      b.count++
      if (r.repaired) b.repaired = true
      if (r.corrected) b.corrected = true
      if (r.forming) b.forming = true
    }
    return b
  }
  refresh(time) {
    const start = floorTime(time, this.frame)
    const first = lower(this.raw, start)
    const index = lower(this.bars, start)
    const exists = this.bars[index]?.time === start
    // Rebuild from the source rows. A revision can lower the previous high.
    if (this.raw[first]?.time < start + this.frame) {
      this.bars.splice(index, exists ? 1 : 0, this.aggregate(first))
    } else if (exists) {
      this.bars.splice(index, 1)
    }
  }

  push(row) {
    const incoming = clean(row, this.step)
    const index = lower(this.raw, incoming.time)
    const current = this.raw[index]
    const grouped = this.bars !== this.raw
    let status

    if (current?.time === incoming.time) {
      if (current.revision > incoming.revision) return 'stale'
      if (current.revision === incoming.revision) {
        const same = ['open', 'high', 'low', 'close', 'forming'].every(
          key => current[key] === incoming[key]
        )
        return same ? 'duplicate' : 'conflict'
      }
      const historical = index < this.raw.length - 1
      incoming.repaired = current.repaired
      incoming.corrected = historical || current.corrected
      status = historical ? 'correction' : 'replace'
      this.raw[index] = incoming
    } else {
      if (index === 0 && this.raw.length === this.limit) return 'expired'
      status = current ? 'backfill' : 'append'
      if (current) incoming.repaired = true
      this.raw.splice(index, 0, incoming)
      if (this.raw.length > this.limit) {
        const evicted = this.raw.shift()
        if (grouped) this.refresh(evicted.time)
      }
    }
    if (grouped) this.refresh(incoming.time)
    return status
  }
  coverage(b) {
    const expected = Math.min(this.frame, this.raw.at(-1).time - b.time + this.step) / this.step
    return {
      ...b,
      missing: expected - b.count,
      partial: !!b.forming || expected < this.frame / this.step,
    }
  }
  visible(left, right) {
    return this.bars.slice(lower(this.bars, left), lower(this.bars, right)).map((b) => this.coverage(b))
  }
  // Count base intervals in visible buckets, even those without any candle.
  // Never iterate through empty time or count slots after the last observation.
  integrity(left, right, bars) {
    const start = Math.max(Math.ceil(left / this.frame) * this.frame, this.bars[0]?.time ?? 0)
    const stop = Math.min(
      Math.ceil(right / this.frame) * this.frame,
      (this.raw.at(-1)?.time ?? -this.step) + this.step
    )
    const expected = Math.max(0, (stop - start) / this.step)
    let received = 0,
      backfilled = 0,
      corrected = 0
    for (const b of bars) {
      received += b.count
      if (b.repaired) backfilled++
      if (b.corrected) corrected++
    }
    return { expected, received, missing: expected - received, backfilled, corrected }
  }
}

export class View {
  constructor() {
    this.span = 90
    this.follow = true
    this.end = 0
  }
  sync(store, constrain = false) {
    const a = store.bars,
      s = store.frame
    if (!a.length) return
    const latest = a.at(-1).time + s * Math.max(3, Math.ceil(this.span * 0.055))
    // Limit a drag at the first candle. A detached short series must not
    // drift right with each tick while it grows to fill the viewport.
    const earliest = a[0].time + s * (constrain ? this.span / 2 : 0)
    this.end = this.follow ? latest : clamp(this.end, Math.min(earliest, latest), latest)
  }
  focus(store, start, length) {
    this.follow = false
    this.span = length + 16
    this.end = start + (length + 7.5) * store.frame
    this.sync(store, true)
  }
  setTimeframe(store, seconds) {
    const center = this.end - (this.span * store.frame) / 2
    store.setFrame(seconds)
    if (this.follow || !store.bars.length) return
    // The center of a zoomed-out chart can predate the entire series. In
    // that case start with the earliest available window in the new frame.
    const first = store.bars[0].time
    this.end = center < first ? first + (this.span - 1) * seconds : center + (this.span * seconds) / 2
    this.sync(store, true)
  }
  move(store, fraction, factor = 1, anchor = 0.5) {
    const span = clamp(this.span * factor, 12, 1600)
    this.end += store.frame * ((span - this.span) * (1 - anchor) + fraction * this.span)
    this.span = span
    this.follow = false
    this.sync(store, true)
  }
}

export function scale(a, b, x, y) {
  return {
    map: (v) => x + ((v - a) / (b - a)) * (y - x),
    invert: (p) => a + ((p - x) / (y - x)) * (b - a),
  }
}
export function ticks(lo, hi, n, minStep = 0) {
  const d = Math.max(minStep, (hi - lo) / Math.max(1, n)),
    unit = 10 ** Math.floor(Math.log10(d))
  const step = [1, 2, 2.5, 5, 10].find((v) => v * unit >= d) * unit
  const out = []
  for (let i = Math.ceil(lo / step); i * step <= hi && out.length < 30; i++) out.push(i * step)
  return out
}

export const patternLength = 12,
  outcomeLength = 5

function complete(store, bar) {
  return !bar.forming && bar.count === store.frame / store.step && bar.close > 0
}

// Inspect the target on the time axis, not by array offset. A missing
// interval must occupy its own slot rather than pulling in an older close.
export function windowInfo(store, end) {
  if (end == null) return []
  const slots = []
  const start = end - (patternLength - 1) * store.frame
  let i = lower(store.bars, start)
  for (let k = 0; k < patternLength; k++) {
    const time = start + k * store.frame
    const b = store.bars[i]?.time === time ? store.bars[i++] : null
    let status = 'complete'
    if (!b) {
      status =
        !store.bars.length || time < store.bars[0].time || time > store.bars.at(-1).time
          ? 'outside'
          : 'missing'
    } else if (b.forming || b.count !== store.frame / store.step) {
      status = store.coverage(b).missing ? 'missing' : 'forming'
    } else if (b.close <= 0) status = 'nonpositive'
    slots.push({ time, status, received: b?.count ?? 0, expected: store.frame / store.step })
  }
  return slots
}

export function previousComplete(store, end) {
  let run = 0
  for (let i = lower(store.bars, end) - 1; i >= 0; i--) {
    const b = store.bars[i]
    if (run && store.bars[i + 1].time !== b.time + store.frame) run = 0
    run = complete(store, b) ? run + 1 : 0
    if (run === patternLength) return store.bars[i + run - 1].time
  }
  return null
}

// Distance in percentage points between paths rebased to their first close.
export function echo(store, end) {
  const a = store.bars,
    s = store.frame,
    n = patternLength,
    h = outcomeLength
  const j = lower(a, end) - n + 1
  if (
    j < 0 ||
    a[j + n - 1]?.time !== end ||
    end - a[j].time !== (n - 1) * s ||
    !a.slice(j, j + n).every((b) => complete(store, b))
  )
    return null
  const path = (i) => a.slice(i, i + n).map((b) => 100 * (b.close / a[i].close - 1))
  const target = path(j),
    length = n + h
  const scores = new Float64Array(Math.max(0, j - length + 1)).fill(Infinity)
  let run = 0,
    eligible = 0
  for (let last = 0; last < j; last++) {
    if (last && a[last].time !== a[last - 1].time + s) run = 0
    run = complete(store, a[last]) ? run + 1 : 0
    if (run < length) continue
    eligible++
    const i = last - length + 1
    let sum = 0
    for (let k = 0; k < n; k++) sum += (100 * (a[i + k].close / a[i].close - 1) - target[k]) ** 2
    scores[i] = sum
  }
  // Three minimum scans avoid sorting every candidate. Exclude overlapping
  // outcomes as well as paths, keeping the earliest match on an exact tie.
  const matches = []
  while (matches.length < 3) {
    let best = Infinity,
      i = -1
    for (let k = 0; k < scores.length; k++) {
      if (scores[k] < best) {
        best = scores[k]
        i = k
      }
    }
    if (i < 0) break
    const error = Math.sqrt(best / n)
    matches.push({
      i,
      time: a[i].time,
      error,
      path: path(i),
      outcome: 100 * (a[i + n + h - 1].close / a[i + n - 1].close - 1),
    })
    scores.fill(Infinity, Math.max(0, i - length + 1), i + length)
  }
  return { start: a[j].time, end, target, matches, eligible, excluded: scores.length - eligible }
}
