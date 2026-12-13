import { chromium, firefox, webkit } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { checkStreamingEdges } from './streaming.js'
const engines = {
  chrome: () => chromium.launch({ channel: 'chrome' }),
  firefox: () => firefox.launch(),
  webkit: () => webkit.launch(),
}
const names = process.argv.slice(2)
for (const name of names.length ? names : ['chrome']) await check(name)

async function check(name) {
  const server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: 0 },
    windowsHide: true,
  })
  let browser
  try {
    const [message] = await once(server.stdout, 'data')
    const url = message.toString().trim().split(' ').at(-1)
    browser = await engines[name]()
    console.log(name, browser.version())
    const p = await browser.newPage({ viewport: { width: 1350, height: 890 }, hasTouch: true })
    p.setDefaultTimeout(7000)
    const errors = []
    p.on('pageerror', (e) => {
      console.error(e)
      errors.push(e.message)
    })
    await p.goto(url)
    await p.waitForSelector('tbody tr')
    await p.waitForFunction(
      () =>
        parseInt(document.querySelector('#metric').textContent) > 0 &&
        document.querySelector('#reset').textContent === 'Reset'
    )
    const amberPixels = await p.evaluate(() => {
      const canvas = document.querySelector('#plot canvas')
      const data = canvas.getContext('2d').getImageData(0, canvas.height - 34, canvas.width, 1).data
      let count = 0
      for (let i = 0; i < data.length; i += 4)
        if (data[i] === 188 && data[i + 1] === 114 && data[i + 2] === 5) count++
      return count
    })
    assert.ok(
      amberPixels >= 14 && amberPixels <= 23,
      'Expected two missing slots, amber width ' + amberPixels
    )
    if (process.env.PREVIEW) await p.screenshot({ path: process.env.PREVIEW })
    if (name === 'chrome') await touchGestures(browser, url)
    await p.locator('tbody button').first().click()
    await p.waitForSelector('#review:not([hidden])')
    await p.waitForFunction(() => document.querySelector('#reset').textContent === 'Go live')
    assert.equal(await p.locator('tbody [aria-pressed=true]').count(), 1)
    if (process.env.REVIEW) await p.screenshot({ path: process.env.REVIEW })
    await p.click('#return')
    assert.equal(await p.isVisible('#review'), false)
    await p.click('#recent')
    await p.waitForFunction(() => document.querySelector('#reset').textContent === 'Reset')
    await p.click('#duplicate')
    assert.match(await p.innerText('#log'), /duplicate/)
    await p.click('#correct')
    assert.match(await p.innerText('#log'), /correction/)
    await p.click('#skip')
    await p.waitForFunction(() => document.querySelector('#log').textContent.includes('Withheld'))
    assert.equal(await p.isDisabled('#repair'), true)
    await p.waitForSelector('#repair:enabled')
    await p.click('#repair')
    assert.match(await p.innerText('#log'), /backfill/)
    await p.click('#disconnect')
    await p.waitForTimeout(1300)
    await p.click('#disconnect')
    await p.waitForFunction(() => document.querySelector('output').textContent.includes('Replayed'))
    await p.click('[data-s="300"]')
    await p.locator('#plot canvas').last().hover()
    await p.mouse.wheel(0, -230)
    await p.waitForFunction(() => document.querySelector('#reset').textContent === 'Go live')
    await p.click('#reset')
    await p.waitForFunction(() => document.querySelector('#reset').textContent === 'Reset')
    const rect = await p.locator('#plot canvas').last().boundingBox()
    await p.mouse.move(rect.x + 180, rect.y + 100)
    await p.mouse.down()
    await p.mouse.move(rect.x + 295, rect.y + 100, { steps: 5 })
    await p.mouse.up()
    await p.waitForFunction(() => document.querySelector('#reset').textContent === 'Go live')
    await p.click('#reset')
    await p.setViewportSize({ width: 375, height: 790 })
    await p.tap('#plot')
    await p.waitForFunction(() => {
      const canvas = document.querySelector('#plot canvas:last-child')
      const [r, g, b] = canvas.getContext('2d').getImageData(2, 2, 1, 1).data
      return r === 244 && g === 242 && b === 255
    })
    if (process.env.MOBILE) await p.screenshot({ path: process.env.MOBILE, fullPage: true })
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 375)
    for (const width of [320, 360, 384, 412]) {
      await p.setViewportSize({ width, height: 790 })
      const boxes = await p
        .locator('.buttons button')
        .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().toJSON()))
      assert.equal(boxes[0].y, boxes[1].y)
      assert.equal(boxes[2].y, boxes[3].y)
      assert.equal(boxes[0].x, boxes[2].x)
      assert.equal(boxes[1].x, boxes[3].x)
      assert.ok(boxes.every((b) => b.height >= 44 && b.right <= width))
      assert.ok(boxes[2].y >= boxes[0].bottom)
    }
    await p.setViewportSize({ width: 320, height: 700 })
    assert.equal(
      await p.evaluate(
        () =>
          document.querySelector('.tools').scrollWidth <= document.querySelector('.tools').clientWidth
      ),
      true
    )
    await p.evaluate(async () => {
      const { createChart } = await import('/src/index.js')
      const host = document.createElement('div')
      host.style.cssText = 'width:300px;height:200px'
      document.body.append(host)
      const next = () => new Promise((resolve) => requestAnimationFrame(resolve))
      let renders = 0
      const probe = createChart(host, { onRender: () => renders++ })
      const data = Array.from({ length: 60 }, (_, i) => ({
        time: i * 60,
        open: 20,
        close: 21,
        high: 22,
        low: 19,
      }))
      probe.setData(data)
      const comparison = probe.compare()
      comparison.matches[0].time = -1
      if (!probe.focusMatch(0) || probe.focusMatch(99)) throw Error('match focus failed')
      probe.resize(440, 300)
      const canvas = host.querySelector('canvas')
      if (canvas.getContext('2d').getImageData(0, 0, 1, 1).data[3] !== 255)
        throw Error('blank on resize')
      await next()
      await next()
      if (canvas.clientWidth !== 440) throw Error('initial observer discarded explicit size')
      const before = renders
      probe.update(data[59])
      await next()
      if (renders !== before) throw Error('duplicate repainted')
      host.style.width = '280px'
      await next()
      await next()
      if (canvas.clientWidth !== 280) throw Error('host resize ignored')
      probe.setTimeframe(300)
      if (probe.focusMatch(0)) throw Error('stale comparison')
      probe.destroy()
      const final = renders
      host.style.width = '290px'
      for (let i = 0; i < 50; i++) {
        const chart = createChart(host)
        chart.resize(440, 300)
        chart.setData([])
        chart.destroy()
        chart.destroy()
        if (host.childElementCount) throw Error('canvas retained')
      }
      await next()
      await next()
      if (renders !== final) throw Error('render after destroy')
      host.remove()
    })
    await p.waitForTimeout(300)
    assert.deepEqual(errors, [])
    await checkEmbeds(p)
    await checkStreamingEdges(browser, url)
    console.log(name, 'browser checks passed')
  } finally {
    await browser?.close()
    server.kill()
  }
}

async function checkEmbeds(page) {
  const result = await page.evaluate(async () => {
    const { createChart } = await import('/src/index.js')
    const next = () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const frame = document.createElement('iframe')
    const loaded = new Promise((resolve) => {
      frame.onload = resolve
    })
    frame.srcdoc = '<section style="width:400px;height:250px"></section>'
    document.body.append(frame)
    await loaded
    const container = document.body.appendChild(document.createElement('div'))
    const shadow = container.attachShadow({ mode: 'open' })
    const second = shadow.appendChild(document.createElement('section'))
    second.style.cssText = 'width:400px;height:250px'
    const hosts = [frame.contentDocument.querySelector('section'), second]
    const retained = [0, 0]
    const charts = hosts.map((host, i) =>
      createChart(host, {
        capacity: 100,
        onRender: (metrics) => {
          retained[i] = metrics.retained
        },
      })
    )
    const candles = Array.from({ length: 110 }, (_, i) => ({
      time: i * 60,
      open: 19,
      close: 20,
      low: 18,
      high: 20,
    }))
    charts[0].setData(candles)
    charts[1].setData(candles.slice(20))
    await next()
    hosts[0].style.width = '220px'
    charts[0].update({ time: 6600, open: 21, close: 22, low: 16, high: 22 })
    await next()
    const widths = hosts.map((host) => host.querySelector('canvas').clientWidth)
    charts.forEach((chart) => chart.destroy())
    const remaining = hosts.map((host) => host.childElementCount)
    frame.remove()
    container.remove()
    return { retained, widths, remaining }
  })
  assert.deepEqual(result, { retained: [100, 90], widths: [220, 400], remaining: [0, 0] })
}

// Chromium can synthesize multiple simultaneous touch contacts. These are
// browser tests, separate from any run on a physical handset.
async function touchGestures(browser, url) {
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
  })
  phone.setDefaultTimeout(5000)
  const cdp = await phone.context().newCDPSession(phone)
  const errors = []
  phone.on('pageerror', (error) => errors.push(error.message))
  await phone.goto(url)
  await phone.waitForSelector('tbody button')
  const visible = () => phone.locator('#metric').evaluate((el) => parseInt(el.textContent))
  const plot = phone.locator('#plot canvas').last()
  const rect = await plot.boundingBox()
  const x = rect.x + 150,
    y = rect.y + 150
  const gesture = async (contacts) => {
    for (let step = 0; step <= 8; step++) {
      const touchPoints = contacts(step).map(([x, y], id) => ({ x, y, id }))
      await cdp.send('Input.dispatchTouchEvent', {
        type: step ? 'touchMove' : 'touchStart',
        touchPoints,
      })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await phone.waitForFunction(() => parseInt(document.querySelector('#metric').textContent) > 20)
  const before = await visible()
  assert.ok(before <= 42, 'too many candles on a narrow screen')
  const crosshairX = () =>
    plot.evaluate((canvas) => {
      // Sample a horizontal strip below the readout, away from the tapped row.
      const dpr = devicePixelRatio
      const width = canvas.width - 76 * dpr
      const pixels = canvas.getContext('2d').getImageData(0, 73 * dpr, width, 60 * dpr).data
      const columns = new Set()
      for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i]) columns.add(((i - 3) / 4) % width)
      }
      if (columns.size > 2 * dpr) throw Error('inspection obscures the plot')
      return columns.size ? Math.min(...columns) / dpr : -1
    })
  await phone.touchscreen.tap(x, y)
  await phone.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  )
  const initialX = await crosshairX()
  assert.ok(initialX > 0, 'missing crosshair after tap')
  const metric = await phone.innerText('#metric')
  await phone.waitForFunction(
    (text) => document.querySelector('#metric').textContent.split(' stored')[0] !== text,
    metric.split(' stored')[0]
  )
  const nextX = await crosshairX()
  assert.ok(nextX > 0 && nextX < initialX, 'touch marker did not follow the candle')
  await gesture((i) => [
    [x - 35 - 8 * i, y],
    [x + 35 + 8 * i, y],
  ])
  await phone.waitForFunction(
    (n) => parseInt(document.querySelector('#metric').textContent) < n / 2,
    before
  )
  await phone.tap('#reset')
  await phone.waitForFunction(() => document.querySelector('#reset').textContent === 'Reset')
  await gesture((i) => [[x + 10 * i, y]])
  await phone.waitForFunction(() => document.querySelector('#reset').textContent === 'Go live')
  await phone.tap('#reset')
  await gesture((i) => [[x, y - 14 * i]])
  await phone.waitForFunction(() => window.scrollY > 20)
  await phone.setViewportSize({ width: 844, height: 390 })
  await phone.waitForFunction(() => document.querySelector('#plot canvas').clientWidth > 700)
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 844)
  assert.deepEqual(errors, [])
  await phone.close()
  console.log('Emulated pinch, drag, vertical scroll and rotation passed')
}
