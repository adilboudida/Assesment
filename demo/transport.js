export function openFeed(since, stream) {
  const endpoint = new URL('/', location.href)
  endpoint.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  endpoint.searchParams.set('since', String(since))
  if (stream) endpoint.searchParams.set('stream', stream)
  return new WebSocket(endpoint)
}
