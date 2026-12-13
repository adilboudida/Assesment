import { clamp, scale, ticks, floorTime, patternLength, outcomeLength } from './core.js'

const up = '#008976',
  down = '#df5264',
  amber = '#bc7205',
  ink = '#192942'
const stamp = (t, long, seconds = false) =>
  new Date(t * 1000)
    .toISOString()
    .slice(long ? 5 : 11, seconds ? 19 : 16)
    .replace('T', ' ')
export function layout(store, view, w, h, digits) {
  const width = Math.max(1, w - 64 - digits * 6)
  // Only a live viewport refits. Manual zoom and historical windows keep their span.
  if (view.follow) view.span = clamp(Math.floor(width / 7.5), 12, 90)
  view.sync(store)
  const step = store.frame,
    right = view.end,
    left = right - view.span * step
  const inset = h < 150 ? 0 : w < 680 ? 72 : 44
  const height = Math.max(1, h - 32 - inset)
  const from = left - step / 2,
    to = right + step / 2
  const bars = store.visible(from, to)
  const integrity = store.integrity(from, to, bars)
  const x = scale(left, right, 0, width)
  let lo = Infinity,
    hi = -Infinity
  for (const b of bars) {
    lo = Math.min(lo, b.low)
    hi = Math.max(hi, b.high)
  }
  if (!bars.length) {
    lo = 0
    hi = 1
  }
  const pad = Math.max((hi - lo) * 0.12, 10 ** -digits * 2)
  const y = scale(lo - pad, hi + pad, height, 0)
  return {
    width,
    height,
    bars,
    integrity,
    x,
    y,
    step,
    pitch: width / view.span,
    left,
    right,
    digits,
    inset,
    fullWidth: w,
  }
}

export function draw(c, g, store, lens, selected) {
  const { width: w, height: h, bars, x, y, step, pitch, left, right, digits } = g
  const price = (v) => v.toFixed(digits)
  c.save()
  c.translate(0, g.inset)
  c.font = '11px Consolas, monospace'
  c.textBaseline = 'middle'
  c.fillStyle = '#fff'
  c.fillRect(0, -g.inset, g.fullWidth, h + g.inset + 33)
  for (const p of ticks(y.invert(h), y.invert(0), Math.floor(h / 61), 10 ** -digits)) {
    const py = Math.round(y.map(p))
    if (py < 8 || py > h - 8) continue
    c.fillStyle = '#edf0f4'
    c.fillRect(0, py, w, 1)
    c.fillStyle = '#677588'
    c.fillText(price(p), w + 9, py)
  }
  const min = ((right - left) * (step >= 3600 ? 116 : 82)) / w
  const stride =
    [
      1, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400, 172800,
      604800,
    ].find((v) => v >= min) || Math.ceil(min / 86400) * 86400
  for (let t = floorTime(left, stride) + stride; t < right; t += stride) {
    const px = Math.round(x.map(t))
    c.fillStyle = '#f1f3f6'
    c.fillRect(px, 0, 1, h)
    c.fillStyle = '#677588'
    const label = stamp(t, step >= 3600 || stride >= 86400 || t % 86400 === 0, stride < 60)
    const half = c.measureText(label).width / 2
    if (px > half && px < w - half) c.fillText(label, px - half, h + 16)
  }
  c.save()
  c.beginPath()
  c.rect(0, 0, w, h)
  c.clip()
  if (selected) {
    const start = x.map(selected.start) - pitch / 2
    const band = (left, count, color) => {
      c.fillStyle = color + '12'
      c.fillRect(left, 0, count * pitch, h)
      c.fillStyle = color
      c.fillRect(left, 0, count * pitch, 3)
    }
    band(start, patternLength, selected.historical ? '#346caf' : '#7162d8')
    if (selected.historical) band(start + patternLength * pitch, outcomeLength, '#16817c')
  }
  if (lens && store.bars.length) {
    const first = store.bars[0].time,
      last = store.bars.at(-1).time
    const occupied = new Set(bars.map((b) => b.time))
    const start = Math.max(first, Math.ceil((left - step / 2) / step) * step)
    const stop = Math.min(last, right + step / 2)
    for (let t = start; t <= stop; t += step) {
      if (occupied.has(t) || t === right + step / 2) continue
      const px = x.map(t) - pitch / 2
      c.fillStyle = '#fff3d9'
      c.fillRect(px, 0, pitch, h)
      c.fillStyle = amber
      c.fillRect(px, h - 4, pitch, 4)
    }
    for (const b of bars) {
      if (b.missing || b.repaired || b.corrected) {
        const px = x.map(b.time)
        c.fillStyle = b.missing ? amber : b.corrected ? '#7862c9' : '#2d83d6'
        c.beginPath()
        c.arc(px, h - 8, 3, 0, 7)
        c.fill()
      }
    }
  }
  for (const b of bars) {
    const px = Math.round(x.map(b.time)),
      a = y.map(b.open),
      z = y.map(b.close)
    const body = Math.max(1, Math.round(pitch * 0.68))
    c.fillStyle = b.close >= b.open ? up : down
    c.fillRect(px, y.map(b.high), 1, Math.max(1, y.map(b.low) - y.map(b.high)))
    c.fillRect(px - Math.floor(body / 2), Math.min(a, z), body, Math.max(1, Math.abs(a - z)))
  }
  c.restore()
  const b = bars.at(-1)
  if (b && b.time === store.bars.at(-1).time) {
    const py = y.map(b.close)
    c.fillStyle = b.close >= b.open ? up : down
    for (let i = 0; i < w; i += 6) c.fillRect(i, py, 3, 1)
    const center = clamp(py, 11, h - 11)
    c.fillRect(w, center - 11, 64 + digits * 6, 22)
    c.fillStyle = 'white'
    c.fillText(price(b.close), w + 8, center)
  }
  if (!bars.length) {
    c.fillStyle = ink
    c.fillText('No data in view', 12, h / 2)
  }
  c.restore()
}

function barStatus(b, selected, lens) {
  if (!b) return 'No observation'
  const state = selected ? 'Selected' : ''
  if (!lens) return state
  const flags = []
  if (b.missing) flags.push(b.missing + ' missing')
  if (b.partial) flags.push('In progress')
  if (b.repaired) flags.push('Backfilled')
  if (b.corrected) flags.push('Corrected')
  if (!flags.length && state) flags.push(state)
  if (b.count > 1 || b.missing) flags.push(b.count + ' received')
  return flags.join(' · ') || 'Complete'
}

function readout(c, g, b, time, selected, lens) {
  const { inset, fullWidth: w, digits, step } = g
  const compact = inset === 72
  const pad = compact ? 10 : 14
  c.fillStyle = selected ? '#f4f2ff' : '#f7f9fc'
  c.fillRect(0, 0, w, inset)
  c.fillStyle = '#e3e8f0'
  c.fillRect(0, inset - 1, w, 1)
  c.textBaseline = 'middle'
  c.font = '600 11px system-ui, sans-serif'
  if (time == null) {
    c.fillStyle = ink
    c.fillText('No candles in view', pad, inset / 2)
    return
  }
  const title = stamp(time, true, step < 60) + ' UTC'
  const status = barStatus(b, selected, lens)
  const mid = compact ? 14 : inset / 2
  c.fillStyle = selected ? '#5545bd' : '#53647c'
  c.fillText(title, pad, mid, compact ? w * 0.44 : 120)
  c.textAlign = 'right'
  c.fillStyle = b?.missing || !b ? '#965702' : '#53647c'
  c.fillText(status, w - pad, mid, compact ? w * 0.46 : 154)
  c.textAlign = 'left'
  if (!b) return
  const left = compact ? pad : 148
  const cell = (w - left - (compact ? pad : 176)) / 4
  for (const [i, key] of ['Open', 'High', 'Low', 'Close'].entries()) {
    const x = left + i * cell
    c.font = '500 11px system-ui, sans-serif'
    c.fillStyle = '#586981'
    c.fillText(key, x, inset - 33, cell - 4)
    c.font = '600 13px system-ui, sans-serif'
    c.fillStyle = key === 'Close' ? (b.close >= b.open ? '#007464' : '#c5364e') : ink
    c.fillText(b[key.toLowerCase()].toFixed(digits), x, inset - 14, cell - 4)
  }
}

export function inspect(c, g, point, store, lens) {
  const { x, y, width: w, height: h, step, digits } = g
  c.clearRect(0, 0, g.fullWidth, h + 33 + g.inset)
  const active = point && point.x >= 0 && point.x <= w && point.y >= g.inset && point.y <= h + g.inset
  const time = active ? Math.round(x.invert(point.x) / step) * step : g.bars.at(-1)?.time
  const b = active ? store.visible(time, time + step)[0] : g.bars.at(-1)
  c.save()
  if (g.inset) readout(c, g, b, time, active, lens)
  if (!active) {
    c.restore()
    return
  }
  c.translate(0, g.inset)
  const px = x.map(time),
    py = point.y - g.inset
  c.strokeStyle = '#76849b'
  c.setLineDash([4, 4])
  c.beginPath()
  c.moveTo(px, 0)
  c.lineTo(px, h)
  c.moveTo(0, py)
  c.lineTo(w, py)
  c.stroke()
  c.font = '11px Consolas, monospace'
  c.textBaseline = 'middle'
  function tag(x, y, label) {
    c.fillStyle = ink
    c.fillRect(x, y, c.measureText(label).width + 16, 22)
    c.fillStyle = 'white'
    c.fillText(label, x + 8, y + 11)
  }
  tag(w, clamp(py - 11, 0, h - 22), y.invert(py).toFixed(digits))
  if (g.inset) {
    c.restore()
    return
  }
  const label = stamp(time, true, step < 60) + ' UTC',
    labelWidth = c.measureText(label).width + 16
  tag(clamp(px - labelWidth / 2, 0, w - labelWidth), h, label)
  const lines = b
    ? [
        'O ' + b.open.toFixed(digits) + '  H ' + b.high.toFixed(digits),
        'L ' + b.low.toFixed(digits) + '  C ' + b.close.toFixed(digits),
      ]
    : ['No observation']
  if (lens && b)
    lines.push(
      b.count + ' received, ' + b.missing + ' missing' + (b.partial ? ' (open)' : ''),
      [b.repaired ? 'Backfilled' : '', b.corrected ? 'Corrected' : ''].filter(Boolean).join(' ')
    )
  lines.filter(Boolean).forEach((v, i) => tag(px > w / 2 ? 6 : Math.max(6, w - 190), 8 + i * 22, v))
  c.restore()
}
