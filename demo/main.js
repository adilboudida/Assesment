import { createChart } from '/src/index.js'
import { openFeed } from './transport.js'
const $ = (id) => document.getElementById(id)
const log = (t) => ($('log').textContent = t)
const date = (t) => new Date(t * 1000).toISOString().slice(5, 16).replace('T', ' ')
let frame = 60,
  pinned,
  latest,
  socket,
  stream,
  retry,
  paused = false,
  skip = false,
  hole,
  delay = 500,
  reviewTime
const recent = new Map()
const pageTheme = document.documentElement.dataset
const systemTheme = matchMedia('(prefers-color-scheme: dark)')
const chart = createChart($('plot'), {
  theme: pageTheme.theme,
  onReset: () => {
    pinned = undefined
    compare()
  },
  onSelect: (t) => {
    pinned = t
    compare()
  },
  onRender: ({ milliseconds, visible, retained, following, integrity }) => {
    $('metric').textContent =
      visible + ' visible / ' + retained + ' stored / ' + milliseconds.toFixed(2) + ' ms'
    $('reset').textContent = following ? 'Reset' : 'Go live'
    $('reset').classList.toggle('live-action', !following)
    const { received, expected, missing, backfilled, corrected } = integrity
    $('coverage').textContent = expected
      ? (missing ? Math.min(99.9, (received / expected) * 100).toFixed(1) : '100') + '%'
      : '—'
    $('coverage').className = missing ? 'warn' : 'pos'
    $('meter').setAttribute('stroke-dasharray', (expected ? (100 * received) / expected : 0) + ' 100')
    $('coverageDetail').textContent = received + ' of ' + expected + ' min in view'
    $('missing').textContent = missing
    $('backfilled').textContent = backfilled
    $('corrected').textContent = corrected
  },
})
function applyTheme(theme) {
  pageTheme.theme = theme
  $('theme').setAttribute('aria-pressed', String(theme === 'dark'))
  $('theme').title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
  chart.setTheme(theme)
}
function followSystem() {
  applyTheme(systemTheme.matches ? 'dark' : 'light')
}
if ('followSystem' in pageTheme) {
  systemTheme.addEventListener('change', followSystem)
  followSystem()
} else applyTheme(pageTheme.theme)
$('theme').onclick = () => {
  systemTheme.removeEventListener('change', followSystem)
  delete pageTheme.followSystem
  applyTheme(pageTheme.theme === 'dark' ? 'light' : 'dark')
  try {
    localStorage.setItem('mychart.theme', pageTheme.theme)
  } catch {
    // Storage may be blocked in an embed or when opening a local file.
  }
}
function describeWindow(result) {
  const slots = chart.windowInfo(pinned)
  const firstProblem = slots.find((s) => s.status !== 'complete')
  const count = slots.filter((s) => s.status === 'complete').length
  const label = count + ' of 12 complete'
  $('slots').setAttribute('aria-label', label)
  if (!$('slots').childElementCount) {
    for (let i = 0; i < 12; i++) $('slots').append(document.createElement('span'))
  }
  Array.from($('slots').children).forEach((node, i) => {
    const slot = slots[i]
    node.className = slot?.status ?? 'outside'
    node.title = slot
      ? date(slot.time) + ' UTC · ' + slot.received + '/' + slot.expected + ' min · ' + slot.status
      : 'No history'
  })
  $('reason').hidden = !!result
  $('previous').hidden = !!result || !slots.length
  $('sample').hidden = !result
  if (result) {
    $('period').textContent = date(result.start) + ' – ' + date(result.end) + ' UTC'
    $('sample').textContent =
      result.eligible.toLocaleString('en-US') +
      ' eligible windows · ' +
      result.excluded.toLocaleString('en-US') +
      ' excluded'
    $('note').textContent = result.matches.length
      ? 'Lower error means a closer fit. Returns describe past moves only.'
      : 'No earlier complete 17-bar sample. Try a shorter timeframe or a later endpoint.'
    return
  }
  $('period').textContent = label
  const why = {
    forming: 'is still forming. The comparison will refresh as data arrives.',
    missing: 'has missing data. The comparison requires 12 consecutive complete candles.',
    outside: 'is outside the available history.',
    nonpositive: 'has a nonpositive close. Percentage comparison needs positive closes.',
  }
  $('reason').textContent = firstProblem
    ? date(firstProblem.time) + ' UTC ' + why[firstProblem.status]
    : 'Waiting for enough price history.'
  $('note').textContent =
    'A comparison also excludes older matches with gaps in the following five candles.'
}
$('previous').onclick = () => {
  const time = chart.previousComplete(pinned)
  if (time == null) {
    $('reason').textContent =
      'No earlier complete window. Choose a shorter timeframe or load more history.'
    $('previous').hidden = true
    return
  }
  pinned = time
  compare()
  chart.focusMatch()
  if (matchMedia('(max-width:940px)').matches) $('plot').scrollIntoView({ block: 'center' })
}
function showMatch(result, index, { preserveView = false } = {}) {
  if (!chart.focusMatch(index, { preserveView })) return
  pinned = result.end
  reviewTime = result.matches[index].time
  $('review').hidden = false
  document.querySelectorAll('tbody button').forEach((button, i) => {
    button.setAttribute('aria-pressed', String(index === i))
    $('traces').children[i].classList.toggle('reviewed', index === i)
  })
  if (!preserveView && matchMedia('(max-width:940px)').matches)
    $('plot').scrollIntoView({ block: 'center' })
}
// Link the table to its traces without panning the price chart on hover.
function preview(row) {
  const traces = $('traces')
  traces.classList.toggle('preview', !!row)
  Array.from(traces.children).forEach((line, i) => {
    line.classList.toggle('highlight', i === row?.sectionRowIndex)
  })
}
const matches = document.querySelector('tbody')
matches.addEventListener('pointerover', (event) => preview(event.target.closest('tr')))
matches.addEventListener('pointerleave', () => preview(null))
matches.addEventListener('focusin', (event) => preview(event.target.closest('tr')))
matches.addEventListener('focusout', () => preview(null))
function compare(keepReview = false) {
  if (!keepReview) reviewTime = undefined
  $('review').hidden = true
  const result = chart.compare(pinned)
  const body = matches
  const count = result?.matches.length ?? 0
  while (body.rows.length > count) body.deleteRow(-1)
  $('echo').classList.toggle('empty', !result)
  $('echo').classList.toggle('no-matches', !count)
  $('jump').textContent = count ? 'Pattern echo · ' + count + (count === 1 ? ' match' : ' matches')
    : result ? 'No matches' : 'Check selection'
  $('traces').replaceChildren()
  describeWindow(result)
  if (!result) {
    reviewTime = undefined
    return
  }
  const paths = [...result.matches.map((m) => m.path), result.target]
  const lo = Math.min(...paths.flat()),
    hi = Math.max(...paths.flat())
  for (const p of paths) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline')
    const points = p.map((v, i) => [6 + i * 24, hi === lo ? 60 : 111 - ((v - lo) * 102) / (hi - lo)])
    line.setAttribute('points', points.join(' '))
    if (p === result.target) {
      $('area').setAttribute('points', points.join(' ') + ' 270,120 6,120')
      $('end').setAttribute('cx', points.at(-1)[0])
      $('end').setAttribute('cy', points.at(-1)[1])
    }
    line.setAttribute('stroke-width', p === result.target ? '3' : '1.6')
    line.setAttribute('fill', 'none')
    $('traces').append(line)
  }
  for (const [index, m] of result.matches.entries()) {
    // Keep the button nodes stable so live updates don't steal keyboard focus.
    let row = body.rows[index]
    if (!row) {
      row = body.insertRow()
      row.insertCell().append(document.createElement('button'))
      row.insertCell()
      row.insertCell()
    }
    const button = row.querySelector('button')
    button.textContent = date(m.time)
    button.setAttribute('aria-pressed', 'false')
    button.onclick = () => showMatch(result, index)
    row.cells[1].textContent = m.error.toFixed(3)
    const outcome = row.cells[2]
    outcome.textContent = (m.outcome >= 0 ? '+' : '') + m.outcome.toFixed(2) + '%'
    outcome.className = m.outcome >= 0 ? 'pos' : 'neg'
    button.setAttribute('aria-label',
      'Inspect match from ' + date(m.time) + ' UTC. Error ' + row.cells[1].textContent +
      ' percentage points. Next five bars ' + outcome.textContent)
  }
  const selected = result.matches.findIndex((m) => m.time === reviewTime)
  preview(body.querySelector('tr:focus-within, tr:hover'))
  // Refresh by timestamp even if a correction changed the match ranking.
  if (selected >= 0) showMatch(result, selected, { preserveView: true })
  else reviewTime = undefined
}
$('return').onclick = () => {
  compare()
  chart.focusMatch()
}
function goLive() {
  chart.reset()
  pinned = undefined
  compare()
}
$('recent').onclick = goLive
$('guide').onclick = () => {
  // Safari does not focus buttons on pointer activation. Give the dialog
  // a consistent return target for both Escape and the Close button.
  $('guide').focus({ preventScroll: true })
  $('help').showModal()
}
$('in').onclick = () => chart.zoom(0.8)
$('out').onclick = () => chart.zoom(1.25)
$('frames').onclick = (e) => {
  if (!e.target.dataset.s) return
  frame = Number(e.target.dataset.s)
  document.querySelectorAll('#frames button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b === e.target))
  })
  chart.setTimeframe(frame)
  pinned = undefined
  compare()
}
$('lens').onclick = () => {
  const on = $('lens').getAttribute('aria-pressed') !== 'true'
  $('lens').setAttribute('aria-pressed', on)
  document.querySelector('.legend').hidden = !on
  $('hint').hidden = on
  $('coverageCard').style.visibility = on ? 'visible' : 'hidden'
  chart.setIntegrity(on)
}
$('reset').onclick = goLive
function remember(b) {
  if ((recent.get(b.time)?.revision ?? -1) >= b.revision) return
  recent.set(b.time, b)
  if (!latest || b.time >= latest.time) latest = b
  for (const t of recent.keys()) if (t < latest.time - 18000) recent.delete(t)
}
function connect() {
  const ws = (socket = openFeed(latest?.time ?? 0, stream))
  ws.onmessage = (e) => {
    if (ws !== socket || paused) return
    delay = 500
    $('status').className = 'online'
    $('status').textContent = 'Live simulation'
    const packet = JSON.parse(e.data)
    const { reset, rows } = packet
    if (packet.stream) stream = packet.stream
    const prev = latest?.time
    let comparisonChanged = false
    if (reset) {
      if (prev != null) log('Feed history refreshed. Live view restored.')
      chart.setData(rows)
      recent.clear()
      latest = pinned = hole = undefined
      skip = false
      rows.slice(-301).forEach(remember)
    } else {
      let recovered = 0
      for (const b of rows) {
        // Withhold every revision of the same timestamp until repair or replay.
        if (rows.length === 1 && ((skip && b.time > latest.time) || hole?.time === b.time)) {
          skip = false
          hole = b
          log('Withheld ' + date(b.time) + ' UTC. The next bar reveals the gap.')
          return
        }
        const status = chart.update(b)
        // A selected bucket can become complete on an ordinary single tick.
        // Older repairs can also change the set of eligible historical matches.
        if (
          status === 'backfill' ||
          status === 'correction' ||
          (pinned != null &&
            b.time >= pinned &&
            b.time < pinned + frame &&
            (status === 'append' || status === 'replace'))
        ) {
          comparisonChanged = true
        }
        if (status === 'backfill' || status === 'append') recovered++
        remember(b)
        if (b.time === hole?.time) hole = undefined
      }
      if (rows.length > 1)
        log(
          `Replayed ${rows.length} snapshots. Restored ${recovered} ${recovered === 1 ? 'bar' : 'bars'}.`
        )
    }
    if (hole && $('repair').disabled && latest.time > hole.time)
      log('Gap at ' + date(hole.time) + ' UTC. Select Backfill to restore the missing bar.')
    $('repair').disabled = !hole || latest.time <= hole.time
    $('skip').disabled = !!hole || skip
    $('quote').textContent = latest.close.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    const change = (latest.close / latest.open - 1) * 100
    $('delta').textContent =
      (change >= 0 ? '+' : '') +
      change.toFixed(3) +
      '% · ' +
      (latest.final === false ? 'Forming' : 'Closed')
    $('delta').className = change >= 0 ? 'pos' : 'neg'
    const newBucket = Math.floor(prev / frame) !== Math.floor(latest.time / frame)
    if (reset || comparisonChanged || (pinned == null && newBucket)) compare(!reset)
  }
  ws.onclose = () => {
    if (ws !== socket || paused) return
    $('status').className = ''
    $('status').textContent = 'Reconnecting'
    retry = setTimeout(connect, delay)
    delay = Math.min(8000, delay * 2)
  }
}
$('disconnect').onclick = () => {
  paused = !paused
  $('disconnect').textContent = paused ? 'Reconnect' : 'Disconnect'
  $('disconnect').classList.toggle('paused', paused)
  clearTimeout(retry)
  if (paused) {
    socket.close()
    $('status').className = ''
    $('status').textContent = 'Offline'
    log('Stream paused. Reconnect to replay missed bars.')
  } else connect()
}
$('duplicate').onclick = () => {
  if (latest) log('Latest snapshot: ' + chart.update(latest) + '. No redraw requested.')
}
$('correct').onclick = () => {
  if (!latest) return
  const old = recent.get(latest.time - 3 * 60)
  if (!old) return log('Past snapshot unavailable.')
  const b = { ...old, revision: old.revision + 1, high: old.high + 40 }
  log(date(b.time) + ' UTC: ' + chart.update(b) + ', revised high ' + b.high.toFixed(2))
  remember(b)
  compare(true)
}
$('skip').onclick = () => {
  skip = true
  $('skip').disabled = true
  log('Waiting for next snapshot...')
}
$('repair').onclick = () => {
  if (!hole) return
  log(date(hole.time) + ' UTC: ' + chart.update(hole))
  remember(hole)
  hole = undefined
  $('repair').disabled = true
  $('skip').disabled = false
  compare(true)
}
connect()
window.addEventListener(
  'pagehide',
  () => {
    paused = true
    systemTheme.removeEventListener('change', followSystem)
    clearTimeout(retry)
    socket.close()
    chart.destroy()
  },
  { once: true }
)
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
