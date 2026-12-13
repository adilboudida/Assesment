import assert from 'node:assert/strict'
import { Store, View, echo } from '../src/core.js'
import { layout } from '../src/render.js'

// Accelerate the feed without sleeping. Sample only after a forced collection.
const capacity = 100000
const row = (i) => ({ time: i * 60, open: 10, low: 8, high: 12, close: 9 + (i % 3) })
function heap() {
  global.gc()
  return process.memoryUsage().heapUsed / 2 ** 20
}
const s = new Store(60, capacity),
  v = new View()
const baseline = heap()
s.history(Array.from({ length: capacity }, (_, i) => row(i)))
console.log('Retained after loading 100k:', (heap() - baseline).toFixed(2), 'MiB')
const samples = []
for (let batch = 0; batch < 10; batch++) {
  for (let i = 0; i < 2000; i++) {
    s.push(row(capacity + batch * 2000 + i))
    const g = layout(s, v, 1024, 480, 2)
    assert.ok(g.bars.length <= v.span + 1)
    if (i % 500 === 0) echo(s, s.bars.at(-2).time)
  }
  assert.equal(s.raw.length, capacity)
  assert.equal(s.bars.length, capacity)
  samples.push((heap() - baseline).toFixed(2))
}
console.log('Retained MiB every 2k updates:', samples.join(', '))
s.history([])
assert.equal(s.bars.length, 0)
console.log('After clearing:', (heap() - baseline).toFixed(2), 'MiB above baseline')
