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
    const p = await browser.newPage({
      viewport: { width: 1350, height: 890 },
      hasTouch: true,
      colorScheme: 'light',
    })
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
    await p.click('#guide')
    await p.waitForSelector('#help[open]')
    await p.keyboard.press('Escape')
    assert.equal(await p.locator('#guide').evaluate((el) => document.activeElement === el), true)
    await p.click('#lens')
    assert.equal(await p.isVisible('#hint'), true)
    assert.equal(await p.isVisible('.legend'), false)
    await p.click('#lens')
    assert.equal(await p.isVisible('.legend'), true)
    await p.click('#in')
    await p.waitForFunction(() => parseInt(document.querySelector('#metric').textContent) < 78)
    await p.click('#out')
    await p.waitForFunction(() => parseInt(document.querySelector('#metric').textContent) > 78)
    await p.click('#reset')
    await p.locator('tbody button').nth(1).focus()
    assert.equal(await p.locator('#traces .highlight:nth-child(2)').count(), 1)
    if (name === 'chrome') await touchGestures(browser, url)
    // Select from the outcome cell as well as the date button.
    const cell = await p.locator('tbody tr:first-child td:last-child').boundingBox()
    await p.mouse.click(cell.x + cell.width / 2, cell.y + cell.height / 2)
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
      return r === 255 && g === 248 && b === 220
    })
    if (process.env.MOBILE) await p.screenshot({ path: process.env.MOBILE, fullPage: true })
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 375)
    for (const width of [320, 360, 384, 412]) {
      await p.setViewportSize({ width, height: 790 })
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
      assert.ok(await p.locator('.tools button, .zoom button').evaluateAll((buttons) =>
        buttons.every((b) => b.clientHeight + 2 >= 44 && b.getBoundingClientRect().right <= innerWidth)
      ))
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
    await p.tap('#jump')
    assert.ok(await p.locator('#echo-title').evaluate(el => el.getBoundingClientRect().top < innerHeight))
    await p.tap('#back')
    assert.ok(await p.locator('#plot').evaluate(el => el.getBoundingClientRect().top < innerHeight))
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
      for (const factor of [0, -1, Number.NaN, Infinity]) {
        let rejected = false
        try { probe.zoom(factor) } catch (err) { rejected = err instanceof RangeError }
        if (!rejected) throw Error('invalid zoom accepted')
      }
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
      const batchStart = renders
      for (let i = 1; i <= 100; i++) probe.update({ ...data[59], time: (59 + i) * 60 })
      await next()
      if (renders !== batchStart + 1) throw Error('burst did not coalesce into one paint')
      const last = { ...data[59], time: 159 * 60, revision: 2 }
      if (probe.update(last) !== 'replace') throw Error('latest revision rejected')
      await next()
      const stable = renders
      if (probe.update({ ...last, close: 20 }) !== 'conflict') throw Error('revision collision')
      if (probe.update({ ...last, revision: 1 }) !== 'stale') throw Error('older revision accepted')
      await next()
      if (renders !== stable) throw Error('discarded update repainted')
      host.style.width = '280px'
      await next()
      await next()
      if (canvas.clientWidth !== 280) throw Error('host resize ignored')
      probe.setTimeframe(300)
      if (probe.focusMatch(0)) throw Error('stale comparison')
      probe.destroy()
      let rejected = false
      try {
        probe.update(last)
      } catch (error) {
        rejected = error.message === 'Chart destroyed'
      }
      if (!rejected) throw Error('write after destroy accepted')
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
    await checkInitialZoom(p)
    await checkEmbeds(p)
    await checkAppearance(browser, url)
    await checkStreamingEdges(browser, url)
    console.log(name, 'browser checks passed')
  } finally {
    await browser?.close()
    server.kill()
  }
}

// Mounting code often calls setData() and zoom() in the same task.
async function checkInitialZoom(page) {
  const result = await page.evaluate(async () => {
    const { createChart } = await import('/src/index.js')
    const frame = () => new Promise(requestAnimationFrame)
    const rows = Array.from({ length: 400 }, (_, i) => ({
      time: 1700000040 + i * 60, open: 10, high: 15, low: 9, close: 11,
    }))
    const host = document.createElement('div')
    host.style.cssText = 'width:390px;height:300px'
    document.body.append(host)
    let visible
    const chart = createChart(host, { onRender: metrics => { visible = metrics.visible } })
    async function zoomAfterLoad(waitForPaint) {
      chart.setData(rows)
      if (waitForPaint) await frame()
      chart.zoom(0.5)
      await frame()
      const canvas = host.querySelector('canvas:last-child')
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
      await frame()
      return { visible, timestamp: canvas.getAttribute('aria-label').split(' ')[0] }
    }
    const immediate = await zoomAfterLoad(false)
    const delayed = await zoomAfterLoad(true)
    chart.destroy()
    host.remove()
    return { immediate, delayed, latest: new Date(rows.at(-1).time * 1000).toISOString() }
  })
  assert.equal(result.immediate.timestamp, result.latest)
  assert.deepEqual(result.immediate, result.delayed)
}

async function checkAppearance(browser, url) {
  const page = await browser.newPage({
    colorScheme: 'dark',
    viewport: { width: 320, height: 750 },
    hasTouch: true,
  })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const verify = async (dark) => {
    await page.waitForSelector('tbody button')
    // Check the actual background of the base canvas and the readout on its overlay.
    await page.waitForFunction((dark) => {
      const [base, overlay] = document.querySelectorAll('#plot canvas')
      const pixel = (c) => c.getContext('2d').getImageData(2, 2, 1, 1).data.join(',')
      return document.documentElement.dataset.theme === (dark ? 'dark' : 'light') &&
        document.querySelector('#theme').getAttribute('aria-pressed') === String(dark) &&
        getComputedStyle(document.querySelector('header')).backgroundColor === 'rgb(36, 36, 36)' &&
        pixel(base) === (dark ? '34,34,34,255' : '255,255,255,255') &&
        pixel(overlay) === (dark ? '44,44,44,255' : '248,248,248,255')
    }, dark)
  }
  await page.goto(url)
  await verify(true)
  await page.evaluate(async () => {
    const icon = new Image()
    icon.src = document.querySelector('link[rel="icon"]').href
    await icon.decode()
  })
  await page.emulateMedia({ colorScheme: 'light' })
  await verify(false)
  await page.locator('tbody button').first().tap()
  await page.waitForFunction(() => document.querySelector('#reset').textContent === 'Go live')
  const period = await page.innerText('#period')
  await page.tap('#theme')
  await verify(true)
  assert.equal(await page.innerText('#period'), period)
  assert.equal(await page.isVisible('#review'), true)
  assert.equal(await page.innerText('#reset'), 'Go live')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
  await page.reload()
  await verify(true)
  await page.tap('#theme')
  await verify(false)
  // An embed can deny storage. Its switch must still work for this session.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('Storage disabled') } })
  })
  await page.reload()
  await verify(false)
  await page.tap('#theme')
  await verify(true)
  assert.deepEqual(errors, [])
  await page.close()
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
    // Offscreen iframes can stop scheduling animation frames in Firefox and WebKit.
    frame.scrollIntoView({ block: 'center' })
    const iframePaint = () => new Promise((done) => frame.contentWindow.requestAnimationFrame(done))
    const container = document.body.appendChild(document.createElement('div'))
    const shadow = container.attachShadow({ mode: 'open' })
    const second = shadow.appendChild(document.createElement('section'))
    second.style.cssText = 'width:400px;height:250px'
    const hosts = [frame.contentDocument.querySelector('section'), second]
    const retained = [0, 0]
    const charts = hosts.map((host, i) =>
      createChart(host, {
        theme: i ? 'dark' : 'light',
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
    await Promise.all([iframePaint(), next()])
    const red = (host) => host.querySelector('canvas').getContext('2d').getImageData(1, 1, 1, 1).data[0]
    if (red(hosts[0]) !== 255 || red(hosts[1]) !== 34) throw Error('themes leaked between charts')
    charts[0].setTheme('dark')
    charts[1].setTheme('light')
    await Promise.all([iframePaint(), next()])
    if (red(hosts[0]) !== 34 || red(hosts[1]) !== 255) throw Error('theme switch failed')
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
