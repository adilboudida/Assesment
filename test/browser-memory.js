import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright-core'

const rounds = Number(process.env.ROUNDS ?? 30)
assert.ok(Number.isInteger(rounds) && rounds >= 3)
const server = spawn(process.execPath, ['server.js'], {
  env: { ...process.env, PORT: '0' },
  windowsHide: true,
})
let browser
try {
  const [message] = await once(server.stdout, 'data')
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage()
  const cdp = await page.context().newCDPSession(page)
  const errors = []
  let feedVersion = 0
  page.on('websocket', socket => socket.on('framereceived', () => feedVersion++))
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(message.toString().trim().split(' ').at(-1))
  await page.waitForSelector('tbody button')
  await page.waitForFunction(() => parseInt(document.querySelector('#metric').textContent) > 0)
  const samples = []
  const start = performance.now()
  async function sample(stage, attemptsLeft = 3) {
    // A tick between garbage collection and the DOM count includes both
    // generations of the match table. Measure between ticks, with the feed live.
    const version = feedVersion
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
    await cdp.send('HeapProfiler.collectGarbage')
    const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage')
    const { nodes, documents, jsEventListeners } = await cdp.send('Memory.getDOMCounters')
    const counts = await page.evaluate(() => ({
      canvases: document.querySelectorAll('canvas').length,
      liveBars: Number(document.querySelector('#metric').textContent.match(/(\d+) stored/)[1]),
    }))
    if (version !== feedVersion) {
      if (attemptsLeft === 1) throw Error('No stable interval for memory sample: ' + stage)
      return sample(stage, attemptsLeft - 1)
    }
    const record = {
      stage,
      seconds: +(0.001 * (performance.now() - start)).toFixed(2),
      usedSize,
      backingStorageSize,
      nodes,
      documents,
      jsEventListeners,
      ...counts,
    }
    samples.push(record)
    console.log(JSON.stringify(record))
    return record
  }
  const baseline = await sample('baseline')
  // Keep the stress fixture in a remote closure. The demo remains connected
  // to its normal 1 Hz WebSocket and never receives the synthetic batch data.
  const fixture = await page.evaluateHandle(async () => {
    const { createChart } = await import('/src/index.js')
    const host = document.body.appendChild(document.createElement('div'))
    host.style.cssText = 'width:900px;height:420px'
    const row = (i) => ({ time: i * 60, open: 10, high: 12, low: 8, close: 9 + (i % 3) })
    let retained = 0,
      renders = 0,
      i = 100000
    const chart = createChart(host, {
      onRender: (m) => {
        retained = m.retained
        renders++
      },
    })
    chart.setData(Array.from({ length: i }, (_, k) => row(k)))
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    await frame()
    return {
      async run() {
        const before = renders
        for (let batch = 0; batch < 40; batch++) {
          if (batch % 10 === 0) chart.setTimeframe(batch % 20 === 0 ? 300 : 60)
          for (let j = 0; j < 50; j++) chart.update(row(i++))
          if (batch % 10 === 0) chart.compare()
          if (batch % 2 === 0) {
            const extra = createChart(host)
            extra.setData([row(i)])
            extra.resize(220, 120)
            extra.destroy()
          }
          await frame()
        }
        if (retained !== 100000 || renders - before < 40) throw Error('incomplete render batch')
      },
      destroy() {
        chart.destroy()
        host.remove()
      },
    }
  })
  await sample('loaded')
  for (let n = 1; n <= rounds; n++) {
    await fixture.evaluate((f) => f.run())
    await wait(Math.max(0, start + n * 10000 - performance.now()))
    await sample(n)
  }
  await fixture.evaluate((f) => f.destroy())
  await fixture.dispose()
  await wait(1000)
  const end = await sample('released')
  const report = {
    chrome: browser.version(),
    updates: rounds * 2000,
    cycles: rounds * 20,
    samples,
    errors,
  }
  if (process.env.PROFILE) await writeFile(process.env.PROFILE, JSON.stringify(report, null, 2) + '\n')
  assert.deepEqual(errors, [])
  assert.ok(end.liveBars - baseline.liveBars >= rounds * 4, 'WebSocket stopped advancing')
  for (const s of samples.slice(2, -1)) {
    assert.equal(s.canvases, 4)
    assert.equal(s.documents, baseline.documents)
    assert.ok(s.jsEventListeners <= baseline.jsEventListeners + 10)
    assert.ok(s.nodes <= baseline.nodes + 25)
  }
  assert.equal(end.canvases, baseline.canvases)
  assert.equal(end.jsEventListeners, baseline.jsEventListeners)
  assert.ok(end.usedSize < baseline.usedSize + 2 ** 21, 'excess heap after destroy')
  console.log('Chrome memory checks passed')
} finally {
  await browser?.close()
  server.kill()
}
