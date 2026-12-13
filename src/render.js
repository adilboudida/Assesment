import { clamp, scale, ticks, floorTime, patternLength, outcomeLength } from './core.js'

// All canvas colors belong to the renderer. Embedded charts may use different
// themes on the same page, independently of the host's styling or preferences.
const light = {
  surface: '#ffffff', grid: '#ededed', vertical: '#f2f2f2', axis: '#616161',
  ink: '#292929', muted: '#626262', crosshair: '#797979', label: '#ffffff',
  strip: '#f8f8f8', selectedStrip: '#fff8dc', divider: '#e5e5e5', accent: '#735600',
  up: '#008976', down: '#df5264', gain: '#007464', loss: '#c5364e',
  gap: '#ffead6', missing: '#bc7205', warning: '#965702',
  corrected: '#a37c00', backfilled: '#2d83d6',
  selection: '#a37c00', match: '#346caf', outcome: '#16817c', tint: '12',
}
const dark = {
  surface: '#222222', grid: '#353535', vertical: '#303030', axis: '#bdbdbd',
  ink: '#f5f5f5', muted: '#bdbdbd', crosshair: '#cecece', label: '#141414',
  strip: '#2c2c2c', selectedStrip: '#352f1d', divider: '#393939', accent: '#f0cc50',
  up: '#35d3b0', down: '#ff7289', gain: '#56e3c1', loss: '#ff8ca0',
  gap: '#492e22', missing: '#ffab58', warning: '#ffd391',
  corrected: '#dbb321', backfilled: '#62b4ff',
  selection: '#dbb321', match: '#79baff', outcome: '#51dace', tint: '21',
}
export function paletteFor(theme) {
  if (theme === 'dark') return dark
  if (theme === 'light') return light
  throw new RangeError('Invalid theme')
}

const stamp = (t, long, seconds = false) =>
  new Date(t * 1000)
    .toISOString()
    .slice(long ? 5 : 11, seconds ? 19 : 16)
    .replace('T', ' ')
// A host can zoom immediately after loading history, before the first paint.
// Fit the same live window in both paths without doing a full layout twice.
export function syncViewport(store, view, hostWidth, digits) {
  const width = Math.max(1, hostWidth - 64 - digits * 6)
  if (view.follow) {
    const pixelsPerSlot = hostWidth <= 540 ? 8.25 : 7.5
    view.span = clamp(Math.floor(width / pixelsPerSlot), 12, 90)
  }
  view.sync(store)
  return width
}

export function layout(store, view, w, h, digits) {
  const width = syncViewport(store, view, w, digits)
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
  const grid = ticks(y.invert(height), y.invert(0), Math.floor(height / 61), 10 ** -digits)
    .map((value) => ({ value, py: Math.round(y.map(value)) }))
    .filter(({ py }) => py >= 8 && py <= height - 8)
  const last = bars.at(-1)
  const live = last && last.time === store.bars.at(-1).time ? last : null
  return {
    width,
    height,
    bars,
    integrity,
    x,
    y,
    grid,
    live,
    step,
    pitch: width / view.span,
    left,
    right,
    digits,
    inset,
    fullWidth: w,
  }
}

// Place all scale text on the overlay. Moving the cursor can then suppress a
// nearby tick or live marker without touching the candle layer.
export function priceLabels(g, cursorY, colors = light) {
  const labels = []
  const center = (py) => clamp(py, 11, Math.max(11, g.height - 11))
  if (cursorY != null) labels.push({ py: center(cursorY), value: g.y.invert(cursorY), color: colors.ink })
  if (g.live) {
    const { open, close } = g.live
    const py = center(g.y.map(close))
    if (!labels.length || Math.abs(labels[0].py - py) >= 24)
      labels.push({ py, value: close, color: close >= open ? colors.gain : colors.loss })
  }
  return labels.concat(g.grid.filter(({ py }) => labels.every((tag) => Math.abs(py - tag.py) >= 19)))
}

export function draw(c, g, store, lens, selected, colors = light) {
  const { width: w, height: h, bars, x, y, step, pitch, left, right } = g
  c.save()
  c.translate(0, g.inset)
  c.font = '11px Consolas, monospace'
  c.textBaseline = 'middle'
  c.fillStyle = colors.surface
  c.fillRect(0, -g.inset, g.fullWidth, h + g.inset + 33)
  for (const { py } of g.grid) {
    c.fillStyle = colors.grid
    c.fillRect(0, py, w, 1)
  }
  const min = ((right - left) * (step >= 3600 ? 116 : 82)) / w
  const stride =
    [
      1, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400, 172800,
      604800,
    ].find((v) => v >= min) || Math.ceil(min / 86400) * 86400
  for (let t = floorTime(left, stride) + stride; t < right; t += stride) {
    const px = Math.round(x.map(t))
    c.fillStyle = colors.vertical
    c.fillRect(px, 0, 1, h)
    c.fillStyle = colors.axis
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
      c.fillStyle = color + colors.tint
      c.fillRect(left, 0, count * pitch, h)
      c.fillStyle = color
      c.fillRect(left, 0, count * pitch, 3)
    }
    band(start, patternLength, selected.historical ? colors.match : colors.selection)
    if (selected.historical) band(start + patternLength * pitch, outcomeLength, colors.outcome)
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
      c.fillStyle = colors.gap
      c.fillRect(px, 0, pitch, h)
      c.fillStyle = colors.missing
      c.fillRect(px, h - 4, pitch, 4)
    }
    for (const b of bars) {
      if (b.missing || b.repaired || b.corrected) {
        const px = x.map(b.time)
        c.fillStyle = b.missing ? colors.missing : b.corrected ? colors.corrected : colors.backfilled
        c.beginPath()
        // Distinguish gold corrections from amber gaps by shape as well as color.
        if (b.corrected && !b.missing) {
          c.moveTo(px, h - 12)
          c.lineTo(px + 4, h - 8)
          c.lineTo(px, h - 4)
          c.lineTo(px - 4, h - 8)
        } else c.arc(px, h - 8, 3, 0, 7)
        c.fill()
      }
    }
  }
  const body = Math.max(1, Math.round(pitch * (g.fullWidth <= 540 ? 0.74 : 0.68)))
  for (const b of bars) {
    const px = Math.round(x.map(b.time)),
      a = y.map(b.open),
      z = y.map(b.close)
    c.fillStyle = b.close >= b.open ? colors.up : colors.down
    c.fillRect(px, y.map(b.high), 1, Math.max(1, y.map(b.low) - y.map(b.high)))
    c.fillRect(px - Math.floor(body / 2), Math.min(a, z), body, Math.max(1, Math.abs(a - z)))
  }
  c.restore()
  const b = g.live
  if (b) {
    const py = y.map(b.close)
    c.fillStyle = b.close >= b.open ? colors.up : colors.down
    for (let i = 0; i < w; i += 6) c.fillRect(i, py, 3, 1)
  }
  if (!bars.length) {
    c.fillStyle = colors.ink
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

function readout(c, g, b, time, selected, lens, colors) {
  const { inset, fullWidth: w, digits, step } = g
  const compact = inset === 72
  const pad = compact ? 10 : 14
  c.fillStyle = selected ? colors.selectedStrip : colors.strip
  c.fillRect(0, 0, w, inset)
  c.fillStyle = colors.divider
  c.fillRect(0, inset - 1, w, 1)
  c.textBaseline = 'middle'
  c.font = '600 12px system-ui, sans-serif'
  if (time == null) {
    c.fillStyle = colors.ink
    c.fillText('No candles in view', pad, inset / 2)
    return
  }
  const title = stamp(time, true, step < 60) + ' UTC'
  const status = barStatus(b, selected, lens)
  const mid = compact ? 14 : inset / 2
  c.fillStyle = selected ? colors.accent : colors.axis
  c.fillText(title, pad, mid, compact ? w * 0.44 : 120)
  c.textAlign = 'right'
  c.fillStyle = b?.missing || !b ? colors.warning : colors.axis
  c.fillText(status, w - pad, mid, compact ? w * 0.46 : 154)
  c.textAlign = 'left'
  if (!b) return
  const left = compact ? pad : 148
  const cell = (w - left - (compact ? pad : 176)) / 4
  for (const [i, key] of ['Open', 'High', 'Low', 'Close'].entries()) {
    const x = left + i * cell
    c.font = '500 12px system-ui, sans-serif'
    c.fillStyle = colors.muted
    c.fillText(key, x, inset - 33, cell - 4)
    c.font = '600 14px system-ui, sans-serif'
    c.fillStyle = key === 'Close' ? (b.close >= b.open ? colors.gain : colors.loss) : colors.ink
    c.fillText(b[key.toLowerCase()].toFixed(digits), x, inset - 14, cell - 4)
  }
}

export function inspect(c, g, point, store, lens, colors = light) {
  const { x, width: w, height: h, step, digits } = g
  c.clearRect(0, 0, g.fullWidth, h + 33 + g.inset)
  const active = point && point.x >= 0 && point.x <= w && point.y >= g.inset && point.y <= h + g.inset
  const time = active ? Math.round(x.invert(point.x) / step) * step : g.bars.at(-1)?.time
  const b = active ? store.visible(time, time + step)[0] : g.bars.at(-1)
  c.save()
  if (g.inset) readout(c, g, b, time, active, lens, colors)
  c.translate(0, g.inset)
  c.font = '11px Consolas, monospace'
  c.textBaseline = 'middle'
  const py = active ? point.y - g.inset : null
  for (const label of priceLabels(g, py, colors)) {
    c.font = label.color ? '600 12px system-ui, sans-serif' : '12px Consolas, monospace'
    if (label.color) {
      c.fillStyle = label.color
      c.fillRect(w, label.py - 11, g.fullWidth - w, 22)
    }
    c.fillStyle = label.color ? colors.label : colors.axis
    c.fillText(label.value.toFixed(digits), w + 8, label.py, Math.max(1, g.fullWidth - w - 12))
  }
  if (!active) {
    c.restore()
    return
  }
  c.font = '11px Consolas, monospace'
  const px = x.map(time)
  c.strokeStyle = colors.crosshair
  c.setLineDash([4, 4])
  c.beginPath()
  c.moveTo(px, 0)
  c.lineTo(px, h)
  c.moveTo(0, py)
  c.lineTo(w, py)
  c.stroke()
  function tag(x, y, label) {
    c.fillStyle = colors.ink
    c.fillRect(x, y, c.measureText(label).width + 16, 22)
    c.fillStyle = colors.label
    c.fillText(label, x + 8, y + 11)
  }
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
