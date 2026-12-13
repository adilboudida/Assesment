import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { WebSocketServer } from 'ws'
import { createMarket } from './demo/market.js'

const host = process.env.MYCHART_HOST || '127.0.0.1'
const server = createServer(async (req, res) => {
  const pathname = req.url.split('?', 1)[0]
  const path = pathname === '/' ? '/demo/index.html' : pathname
  if (!/^\/(demo|src)\/[a-z]+\.(html|js|css)$/.test(path)) return res.writeHead(404).end()
  try {
    const file = await readFile(new URL('.' + path, import.meta.url))
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Type',
      { html: 'text/html', js: 'text/javascript', css: 'text/css' }[path.split('.').pop()]
    )
    res.end(file)
  } catch {
    res.writeHead(404).end()
  }
})
async function listen(port) {
  server.listen(port, host)
  await once(server, 'listening')
}
// Parallel checkouts can share a machine. Respect an explicitly requested port.
try {
  await listen(Number(process.env.PORT || 4173))
} catch (error) {
  if (error.code !== 'EADDRINUSE' || process.env.PORT) throw error
  await listen(0)
}
const sockets = new WebSocketServer({ server, path: '/', maxPayload: 1024 })
const market = createMarket()
sockets.on('connection', (socket, req) => {
  socket.on('error', () => socket.terminate())
  const params = new URL(req.url, 'http://localhost').searchParams
  socket.send(JSON.stringify(market.snapshot(Number(params.get('since')), params.get('stream'))))
})
setInterval(() => {
  const bar = market.tick()
  const packet = JSON.stringify({ rows: [bar] })
  for (const socket of sockets.clients) {
    if (socket.bufferedAmount > 1000000) socket.terminate()
    else if (socket.readyState === 1) socket.send(packet)
  }
}, 1000)
console.log('MyChart running at http://' + host + ':' + server.address().port)
