// Local handset check. With no addresses this only builds an offline HTML file.
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { isIPv4 } from 'node:net'
import { WebSocketServer, WebSocket } from 'ws'

const [host, phone] = process.argv.slice(2)
const offline = !host && !phone
const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const modules = [
  'src/core.js',
  'src/render.js',
  'src/index.js',
  ...(offline ? ['demo/market.js', 'demo/offline.js'] : ['demo/transport.js']),
  'demo/main.js',
]
const code = modules
  .map((file) =>
    read(file)
      .replace(/^import [^'"]+ from ['"][^'"]+['"]$/gm, '')
      .replace(/^export /gm, '')
  )
  .join('\n')
const checklist = `
  const seen = new Set()
  function mark(name) {
    if (seen.has(name)) return
    seen.add(name)
    document.querySelector('[data-test="'+name+'"]').classList.add('done')
    $('progress').textContent = seen.size + ' of 6'
    if (!offline) fetch('/result/'+name, {method:'POST'}).catch(()=>{})
  }
  const touched = new Set()
  let gesture, initialPeriod, startCount, startX
  const count = () => parseInt($('metric').textContent)
  $('plot').addEventListener('pointerdown', e => {
    if(e.pointerType !== 'touch') return
    touched.add(e.pointerId)
    initialPeriod = $('period').textContent
    startCount = count()
    startX = e.clientX
    gesture = touched.size > 1 ? 'pinch' : 'tap'
  })
  $('plot').addEventListener('pointermove', e => {
    if (touched.has(e.pointerId) && gesture === 'tap' && Math.abs(e.clientX-startX)>10) gesture='drag'
  })
  $('plot').addEventListener('pointercancel',e => touched.delete(e.pointerId))
  $('plot').addEventListener('pointerup', e => {
    if (!touched.delete(e.pointerId) || touched.size) return
    const action = gesture, before = startCount, period = initialPeriod
    setTimeout(() => {
      if(action === 'pinch' && Math.abs(count() - before)>3) mark('pinch')
      if(action === 'tap' && period !== $('period').textContent && !$('period').textContent.includes('Choose')) mark('tap')
      if(action === 'drag' && $('reset').textContent === 'Go live') mark('pan')
    },150)
  })
  const landscape = matchMedia('(orientation: landscape)')
  landscape.addEventListener('change', () => setTimeout(() => {
    if(document.documentElement.scrollWidth <= innerWidth && $('plot').clientWidth === $('plot').querySelector('canvas').clientWidth) mark('rotate')
  },500))
  let firstQuote
  setInterval(() => {
    const quote = $('quote').textContent
    if(quote !== '...' && count() > 0) {
      firstQuote ??= quote
      if(firstQuote !== quote) mark('feed')
    }
    if($('log').textContent.includes('Replayed')) mark('replay')
  },500)
`
const logic = offline ? code.replace('Live simulation', 'Offline simulation') : code
if (offline && logic.includes('new WebSocket(')) throw Error('Offline feed unavailable')
const html = read('demo/index.html')
  .replace(
    /<link rel="stylesheet"[^>]+>/,
    () =>
      '<style>' +
      read('demo/style.css') +
      '#checks{padding:10px 14px;margin-top:12px;font-size:13px}#checks ul{display:flex;flex-wrap:wrap;gap:8px 15px;list-style:none;padding:0;margin:8px 0}#checks li:before{content:"○ "}#checks .done{color:var(--green)}#checks .done:before{content:"✓ "}#progress{float:right}#checks details{color:var(--muted)}</style>'
  )
  .replace(
    '<main>',
    `<main><section id="checks" class="panel"><b id="progress">0 of 6</b><b>${offline ? 'Offline' : 'Wi-Fi'} phone check</b>
    <ul>${['feed', 'tap', 'pan', 'pinch', 'rotate', 'replay'].map((k) => '<li data-test="' + k + '">' + k + '</li>').join('')}</ul>
    <details><summary>How to test</summary><p>Wait for a price change. Tap a candle near the center, drag sideways, then spread two fingers on the chart. Rotate the phone. In Feed lab, disconnect for three seconds and reconnect. ${offline ? 'All checks run locally. Replay uses a timer.' : 'Only completed check names go back to your PC.'}</p></details></section>`
  )
  .replace(
    /<script type="module"[^>]+><\/script>/,
    () => `<script type="module">const offline=${offline};\n${logic}\n${checklist}</script>`
  )
if (offline) {
  writeFileSync('MyChart-phone.html', html)
  console.log('Created MyChart-phone.html')
} else {
  const net = Object.values(networkInterfaces())
    .flat()
    .find((i) => i.address === host && !i.internal)
  const privateIP = (ip) => isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
  const subnet = (ip) =>
    ip
      .split('.')
      .map((v, i) => v & net.netmask.split('.')[i])
      .join('.')
  if (!net || !privateIP(host) || !privateIP(phone) || host === phone || subnet(host) !== subnet(phone))
    throw Error('Use two distinct private IPv4 addresses on the same local network')
  // A local restart during an active test can keep its QR code until the original expiry.
  const token = process.env.MYCHART_TEST_TOKEN || randomBytes(16).toString('hex')
  const ttl = Math.min(
    900000,
    Number(process.env.MYCHART_TEST_EXPIRY ?? Date.now() + 900000) - Date.now()
  )
  if (!/^[0-9a-f]{32}$/.test(token) || !(ttl > 0)) throw Error('Invalid or expired test link')
  const session = randomBytes(20).toString('hex')
  const allowed = (req) => req.socket.remoteAddress === phone && req.headers.host === host + ':4187'
  const signed = (req) => allowed(req) && req.headers.cookie?.split('; ').includes('mychart=' + session)
  const origin = 'http://' + host + ':4187'
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    if (allowed(req) && req.method === 'GET' && req.url === '/' + token) {
      res.setHeader(
        'Set-Cookie',
        'mychart=' + session + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + Math.ceil(ttl / 1000)
      )
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end(html)
      console.log('Phone requested test page')
    } else if (
      signed(req) &&
      req.headers.origin === origin &&
      req.method === 'POST' &&
      /^\/result\/(feed|tap|pan|pinch|rotate|replay)$/.test(req.url)
    ) {
      console.log('Completed', req.url.slice(8))
      res.writeHead(204).end()
    } else res.writeHead(404).end()
  })
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 })
  server.on('upgrade', (req, socket, head) => {
    if (
      !signed(req) ||
      req.headers.origin !== origin ||
      !/^\/\?since=\d{1,13}(&stream=\d{1,16})?$/.test(req.url)
    )
      return socket.destroy()
    sockets.handleUpgrade(req, socket, head, (client) => {
      const source = new WebSocket('ws://127.0.0.1:' + Number(process.env.PORT || 4173) + req.url)
      source.on('message', (data) => {
        if (client.readyState === 1 && client.bufferedAmount < 1000000) client.send(data.toString())
        else client.terminate()
      })
      source.on('error', () => client.close())
      source.on('close', () => client.close())
      client.on('error', () => source.terminate())
      client.on('close', () => source.terminate())
    })
  })
  server.listen(4187, host, () => console.log(origin + '/' + token))
  setTimeout(() => process.exit(0), ttl)
}
