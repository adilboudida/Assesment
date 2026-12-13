import assert from 'node:assert/strict'

// Control the feed clock so the partial candle and connection loss are deterministic.
export async function checkStreamingEdges(browser, url) {
  const p = await browser.newPage({ viewport: { width: 1350, height: 890 } })
  p.setDefaultTimeout(6000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const row = (i) => ({ time: i * 60, revision: 1, open: 100, high: 102, low: 99, close: 100 + (i % 3) })
  let socket
  await p.routeWebSocket('**', (ws) => {
    const initial = !socket
    socket = ws
    const rows = initial
      ? Array.from({ length: 3601 }, (_, i) => row(30000 + i))
      : [row(33605), row(33606), row(33607)]
    ws.send(JSON.stringify({ reset: initial, rows }))
  })
  const waitForCount = (n) =>
    p.waitForFunction((n) => document.getElementById('metric').textContent.includes(n + ' stored'), n)
  await p.goto(url)
  await waitForCount(3601)
  const plot = p.locator('#plot canvas').last()
  await plot.focus()
  await plot.press('ArrowLeft')
  await p.waitForFunction(() =>
    document.querySelector('#plot canvas:last-child').getAttribute('aria-label').includes('close')
  )
  await plot.press('ArrowLeft')
  await plot.press('Enter')
  await p.waitForSelector('tbody button')
  await plot.press('+')
  await p.waitForFunction(() => parseInt(document.querySelector('#metric').textContent) < 80)
  await plot.press('Escape')
  await p.waitForFunction(() => document.querySelector('#reset').textContent === 'Reset')
  await p.click('[data-s="300"]')
  const r = await plot.boundingBox()
  // Latest bar is 5 slots from the right, with a 76px price axis.
  await p.mouse.click(r.x + ((r.width - 76) * 85) / 90, r.y + 170)
  await p.waitForSelector('aside.empty')
  assert.equal(await p.locator('#slots .forming').count(), 1)
  for (let i = 33601; i <= 33605; i++) {
    socket.send(JSON.stringify({ rows: [row(i)] }))
    await waitForCount(i - 29999)
  }
  await p.waitForSelector('tbody button')
  assert.match(await p.innerText('#period'), /08:00 UTC$/)
  assert.equal(await p.locator('#slots .complete').count(), 12)
  await socket.close({ code: 1011, reason: 'simulated disconnect' })
  await waitForCount(3608)
  assert.match(await p.innerText('#log'), /Restored 2 bars/)
  await p.click('[data-s="3600"]')
  await plot.hover()
  await p.mouse.wheel(0, 300)
  await p.waitForFunction(() => document.querySelector('#reset').textContent === 'Go live')
  await p.click('[data-s="60"]')
  await p.waitForFunction(() => parseInt(document.querySelector('#metric').textContent) > 90)

  await p.setViewportSize({ width: 390, height: 844 })
  await p.click('#reset')
  await p.click('#skip')
  socket.send(JSON.stringify({ rows: [{ ...row(33608), final: false }] }))
  socket.send(JSON.stringify({ rows: [{ ...row(33608), revision: 2, final: true }] }))
  socket.send(JSON.stringify({ rows: [row(33609)] }))
  // The default comparison ends on the penultimate stored candle.
  socket.send(JSON.stringify({ rows: [row(33610)] }))
  await p.waitForSelector('aside.empty')
  await p.waitForFunction(() => document.querySelector('#missing').textContent === '1')
  assert.equal(await p.locator('#slots .missing').count(), 1)
  await p.click('#previous')
  await p.waitForSelector('tbody button')
  assert.match(await p.innerText('#period'), /08:07 UTC$/)
  await p.click('#recent')
  await p.waitForSelector('aside.empty')
  const repair = p.locator('#repair')
  const top = () => repair.evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
  const before = await top()
  await repair.click()
  await p.waitForSelector('tbody button')
  await p.waitForFunction(
    () =>
      document.querySelector('#missing').textContent === '0' &&
      document.querySelector('#backfilled').textContent === '1'
  )
  assert.ok(Math.abs((await top()) - before) < 2, 'Backfill moved after repair')
  assert.deepEqual(errors, [])
  await p.close()
}
