import {
  Store,
  View,
  echo,
  clamp,
  patternLength,
  outcomeLength,
  windowInfo,
  previousComplete,
} from './core.js'
import { layout, draw, inspect, paletteFor, syncViewport } from './render.js'

export function createChart(host, options = {}) {
  const { interval = 60, capacity = 100000, precision = 2, onSelect, onRender } = options
  if (!Number.isInteger(precision) || precision < 0 || precision > 10)
    throw new RangeError('Invalid precision')
  let colors = paletteFor(options.theme ?? 'light')
  const store = new Store(interval, capacity),
    view = new View()
  const doc = host.ownerDocument,
    win = doc.defaultView
  const root = doc.createElement('div')
  root.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden'
  function layer() {
    const el = doc.createElement('canvas')
    el.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:pan-y'
    root.append(el)
    return el.getContext('2d')
  }
  const base = layer(),
    overlay = layer(),
    el = overlay.canvas
  const instructions =
    'Candlestick chart. Arrow keys inspect candles. Plus and minus zoom. Enter selects. Escape returns to live.'
  el.tabIndex = 0
  el.setAttribute('role', 'group')
  el.setAttribute('aria-label', instructions)
  base.canvas.setAttribute('aria-hidden', 'true')
  el.style.outlineOffset = '-3px'
  el.style.cursor = 'crosshair'
  host.append(root)
  let width,
    height,
    ratio,
    raf = 0,
    dead = false,
    dirty = true,
    geometry,
    point,
    selection,
    lens = true
  let comparison
  function paint() {
    raf = 0
    const start = performance.now(),
      changed = dirty
    if (dirty) {
      geometry = layout(store, view, width, height, precision)
      draw(base, geometry, store, lens, selection, colors)
      dirty = false
    }
    // Keep a tap on the chosen candle as the live feed or screen size changes.
    if (point?.time != null) {
      point.x = geometry.x.map(point.time)
      if (point.keyboard) {
        const bar = store.visible(point.time, point.time + store.frame)[0]
        point.y = geometry.inset + (bar ? geometry.y.map(bar.close) : geometry.height / 2)
        const value = bar
          ? `Open ${bar.open.toFixed(precision)}, high ${bar.high.toFixed(precision)}, low ${bar.low.toFixed(precision)}, close ${bar.close.toFixed(precision)}, ${bar.missing} missing`
          : 'No observation'
        el.setAttribute('aria-label', new Date(point.time * 1000).toISOString() + ' ' + value)
      }
    }
    if (!point?.keyboard && el.getAttribute('aria-label') !== instructions)
      el.setAttribute('aria-label', instructions)
    inspect(overlay, geometry, point, store, lens, colors)
    if (changed)
      onRender?.({
        milliseconds: performance.now() - start,
        visible: geometry.bars.length,
        integrity: geometry.integrity,
        retained: store.raw.length,
        following: view.follow,
      })
  }
  function request(full = true) {
    if (dead) return
    dirty ||= full
    if (!raf) raf = win.requestAnimationFrame(paint)
  }
  function resize(w = host.clientWidth, h = host.clientHeight) {
    if (dead) return
    if (!Number.isFinite(w) || !Number.isFinite(h) || w < 0 || h < 0)
      throw new RangeError('Invalid size')
    const initial = width == null
    w = Math.max(1, w)
    h = Math.max(1, h)
    const dpr = win.devicePixelRatio || 1
    if (w === width && h === height && dpr === ratio) return
    width = w
    height = h
    ratio = dpr
    root.style.width = width + 'px'
    root.style.height = height + 'px'
    for (const ctx of [base, overlay]) {
      ctx.canvas.width = Math.round(width * ratio)
      ctx.canvas.height = Math.round(height * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    }
    if (initial) return request()
    // Changing the backing sizes erases both layers. Repaint before the
    // browser composites this resize, even inside a ResizeObserver callback.
    win.cancelAnimationFrame(raf)
    dirty = true
    paint()
  }
  let hostWidth = host.clientWidth,
    hostHeight = host.clientHeight
  const observer = new win.ResizeObserver(() => {
    if (
      host.clientWidth !== hostWidth ||
      host.clientHeight !== hostHeight ||
      ratio !== win.devicePixelRatio
    ) {
      hostWidth = host.clientWidth
      hostHeight = host.clientHeight
      resize()
    }
  })
  observer.observe(host)
  resize()
  const events = new win.AbortController(),
    points = new Map()
  const listen = (type, fn) => el.addEventListener(type, fn, { signal: events.signal, passive: false })
  listen('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !geometry || !store.bars.length) return
    const { key } = e
    if (!['ArrowLeft', 'ArrowRight', '+', '=', '-', 'Enter', 'Escape'].includes(key)) return
    e.preventDefault()
    if (key === 'Escape') {
      reset()
      options.onReset?.()
      return
    }
    if (key === 'Enter') {
      if (point?.keyboard) onSelect?.(point.time)
      return
    }
    if (key === '+' || key === '=' || key === '-') {
      zoom(key === '-' ? 1.25 : 0.8)
      return
    }
    const delta = key === 'ArrowLeft' ? -1 : 1
    const first = store.bars[0].time,
      last = store.bars.at(-1).time
    const candidate = point?.keyboard
      ? point.time + delta * store.frame
      : ((delta < 0 ? geometry.bars.at(-1)?.time : geometry.bars[0]?.time) ??
        Math.floor(geometry.right / store.frame) * store.frame)
    const time = clamp(candidate, first, last)
    view.follow = false
    view.end = clamp(view.end, time + store.frame, time + (view.span - 1) * store.frame)
    point = { time, keyboard: true }
    request()
  })
  function local(e) {
    const r = el.getBoundingClientRect()
    return { x: ((e.clientX - r.left) * width) / r.width, y: ((e.clientY - r.top) * height) / r.height }
  }
  let origin, moved
  listen('pointerdown', (e) => {
    if (e.button !== 0) return
    const start = local(e)
    if (geometry && start.y < geometry.inset) return
    el.setPointerCapture(e.pointerId)
    point = origin = start
    points.set(e.pointerId, point)
    moved = points.size > 1
    request(false)
  })
  function gesture() {
    const [a, b] = points.values()
    return b
      ? { x: (a.x + b.x) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
      : { x: a.x, d: 1 }
  }
  listen('pointermove', (e) => {
    point = local(e)
    if (geometry && points.has(e.pointerId)) {
      const prev = gesture(),
        w = geometry.width
      points.set(e.pointerId, point)
      const next = gesture()
      moved ||= Math.hypot(point.x - origin.x, point.y - origin.y) > 4
      if (moved) {
        view.move(store, (prev.x - next.x) / w, prev.d / next.d, clamp(next.x / w, 0, 1))
        point = null
      }
    }
    request(!point)
  })
  function release(e) {
    if (!points.delete(e.pointerId)) return
    if (
      e.type === 'pointerup' &&
      !moved &&
      geometry &&
      point &&
      point.x >= 0 &&
      point.y >= geometry.inset &&
      point.x < geometry.width &&
      point.y < geometry.inset + geometry.height
    ) {
      const t = Math.round(geometry.x.invert(point.x) / store.frame) * store.frame
      if (e.pointerType === 'touch') point.time = t
      onSelect?.(t)
    }
    if (e.type !== 'pointerup') point = null
    request(false)
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(type, release)
  listen('pointerleave', (e) => {
    if (e.pointerType !== 'touch' && !points.size) {
      point = null
      request(false)
    }
  })
  listen('wheel', (e) => {
    if (!geometry) return
    const cursor = local(e)
    if (cursor.y < geometry.inset) return
    e.preventDefault()
    point = cursor
    view.move(
      store,
      0,
      Math.exp(clamp(e.deltaY * (e.deltaMode ? 0.04 : 0.002), -0.6, 0.6)),
      clamp(point.x / geometry.width, 0, 1)
    )
    request()
  })
  function reset() {
    active()
    view.follow = true
    view.span = 90
    point = null
    selection = comparison && { start: comparison.start }
    request()
  }
  function zoom(factor) {
    active()
    if (!Number.isFinite(factor) || factor <= 0) throw new RangeError('Invalid zoom factor')
    if (!store.bars.length || factor === 1) return
    if (view.follow) syncViewport(store, view, width, precision)
    // Derive the anchor from current state, even for multiple calls in one frame.
    let anchor = view.follow ? 1 : 0.5
    if (point?.time != null) {
      const duration = view.span * store.frame
      anchor = clamp(1 - (view.end - point.time) / duration, 0, 1)
    }
    view.move(store, 0, factor, anchor)
    request()
  }
  function active() {
    if (dead) throw new Error('Chart destroyed')
  }
  return {
    setData(rows) {
      active()
      store.history(rows)
      comparison = null
      reset()
    },
    update(row) {
      active()
      const status = store.push(row)
      if (!['expired', 'duplicate', 'stale', 'conflict'].includes(status)) request()
      return status
    },
    setTimeframe(seconds) {
      active()
      view.setTimeframe(store, seconds)
      comparison = selection = point = null
      request()
    },
    setIntegrity(enabled) {
      active()
      lens = enabled
      request()
    },
    setTheme(theme) {
      active()
      const next = paletteFor(theme)
      if (next === colors) return
      colors = next
      request()
    },
    windowInfo(end = store.bars.at(-2)?.time) {
      active()
      return windowInfo(store, end)
    },
    previousComplete(end = store.bars.at(-2)?.time) {
      active()
      return end == null ? null : previousComplete(store, end)
    },
    compare(end = store.bars.at(-2)?.time) {
      active()
      const result = end == null ? null : echo(store, end)
      comparison = result && { start: result.start, matches: result.matches.map((m) => m.time) }
      selection = result && { start: result.start }
      request()
      return result
    },
    focusMatch(index = null, { preserveView = false } = {}) {
      active()
      const start = index === null ? comparison?.start : comparison?.matches[index]
      if (!Number.isFinite(start) || !store.bars.length || start < store.bars[0].time) return false
      const historical = index !== null
      selection = { start, historical }
      if (!preserveView) {
        view.focus(store, start, patternLength + (historical ? outcomeLength : 0))
        point = null
      }
      request()
      return true
    },
    reset,
    zoom,
    resize,
    destroy() {
      if (dead) return
      dead = true
      events.abort()
      observer.disconnect()
      points.clear()
      win.cancelAnimationFrame(raf)
      root.remove()
      store.history([])
      geometry = comparison = selection = null
      base.canvas.width = overlay.canvas.width = 0
    },
  }
}
