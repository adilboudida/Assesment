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
const chart = createChart($('plot'), {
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
    const { received, expected, missing, backfilled, corrected } = integrity
    $('coverage').textContent = expected
      ? (missing ? Math.min(99.9, (received / expected) * 100).toFixed(1) : '100') + '%'
      : '—'
    $('coverage').className = missing ? 'warn' : 'pos'
    $('coverageDetail').textContent = received + ' / ' + expected + ' min in view'
    $('missing').textContent = missing
    $('backfilled').textContent = backfilled
    $('corrected').textContent = corrected
  },
})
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
      ? 'Lower error means a closer fit. Values are in percentage points. Outcomes show historical moves only.'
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
function showMatch(result, index, scroll = true) {
  if (!chart.focusMatch(index)) return
  pinned = result.end
  reviewTime = result.matches[index].time
  $('review').hidden = false
  document.querySelectorAll('tbody button').forEach((button, i) => {
    button.setAttribute('aria-pressed', String(index === i))
    $('paths').children[i].setAttribute('stroke', index === i ? '#346caf' : '#c9d4e3')
  })
  if (scroll && matchMedia('(max-width:940px)').matches) $('plot').scrollIntoView({ block: 'center' })
}
function compare(keepReview = false) {
  if (!keepReview) reviewTime = undefined
  $('review').hidden = true
  const result = chart.compare(pinned)
  const body = document.querySelector('tbody')
  const count = result?.matches.length ?? 0
  while (body.rows.length > count) body.deleteRow(-1)
  document.querySelector('aside').classList.toggle('empty', !result)
  $('paths').replaceChildren()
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
    line.setAttribute(
      'points',
      p.map((v, i) => [6 + i * 24, 125 - ((v - lo) * 114) / (hi - lo || 1)].join(',')).join(' ')
    )
    line.setAttribute('stroke', p === result.target ? '#6551d9' : '#a5b6ca')
    line.setAttribute('stroke-width', p === result.target ? '3' : '1.6')
    line.setAttribute('fill', 'none')
    $('paths').append(line)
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
    button.setAttribute('aria-label', 'Inspect match from ' + date(m.time) + ' UTC')
    button.setAttribute('aria-pressed', 'false')
    button.onclick = () => showMatch(result, index)
    row.cells[1].textContent = m.error.toFixed(3)
    const outcome = row.cells[2]
    outcome.textContent = (m.outcome >= 0 ? '+' : '') + m.outcome.toFixed(2) + '%'
    outcome.className = m.outcome >= 0 ? 'pos' : 'neg'
  }
  const selected = result.matches.findIndex((m) => m.time === reviewTime)
  if (selected >= 0) showMatch(result, selected, false)
  else if (reviewTime != null) {
    reviewTime = undefined
    chart.focusMatch()
  }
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
$('frames').onclick = (e) => {
  if (!e.target.dataset.s) return
  frame = Number(e.target.dataset.s)
  document.querySelectorAll('#frames button').forEach((b) => {
    b.classList.toggle('active', b === e.target)
    b.setAttribute('aria-pressed', String(b === e.target))
  })
  chart.setTimeframe(frame)
  pinned = undefined
  compare()
}
$('lens').onclick = () => {
  const on = $('lens').getAttribute('aria-pressed') !== 'true'
  $('lens').setAttribute('aria-pressed', on)
  document.querySelector('.legend').style.visibility = on ? 'visible' : 'hidden'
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
    if (
      reset ||
      comparisonChanged ||
      rows.length > 1 ||
      (pinned == null && Math.floor(prev / frame) !== Math.floor(latest.time / frame))
    )
      compare(!reset)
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
    clearTimeout(retry)
    socket.close()
    chart.destroy()
  },
  { once: true }
)
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
