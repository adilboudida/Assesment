import { createMarket } from './market.js'

// Same snapshots as the WebSocket demo, with a local timer for file://.
const market = createMarket()
let connected
const clock = setInterval(() => {
  const rows = [market.tick()]
  connected?.onmessage?.({ data: JSON.stringify({ rows }) })
}, 1000)
window.addEventListener('pagehide', () => clearInterval(clock), { once: true })

export function openFeed(since, stream) {
  const packet = market.snapshot(since, stream)
  const link = {
    close() {
      if (connected === link) connected = null
      link.onclose?.()
    },
  }
  connected = link
  queueMicrotask(() => {
    if (connected === link) link.onmessage?.({ data: JSON.stringify(packet) })
  })
  return link
}
