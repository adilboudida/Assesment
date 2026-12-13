import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { WebSocketServer } from 'ws'
import { createMarket } from './demo/market.js'

const server = createServer(async (req, res) => {
  const path = req.url === '/' ? '/demo/index.html' : req.url
  if (!/^\/(demo|src)\/[a-z]+\.(html|js|css)$/.test(path)) return res.writeHead(404).end()
  try {
    const file = await readFile(new URL('.' + path, import.meta.url))
    res.setHeader(
      'Content-Type',
      { html: 'text/html', js: 'text/javascript', css: 'text/css' }[path.split('.').pop()]
    )
    res.end(file)
  } catch {
    res.writeHead(404).end()
  }
})
const sockets = new WebSocketServer({ server, maxPayload: 1024 })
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
server.listen(Number(process.env.PORT || 4173), '127.0.0.1', () =>
  console.log('Strata running at http://127.0.0.1:' + server.address().port)
)
