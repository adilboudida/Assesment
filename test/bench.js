import assert from 'node:assert/strict'
import { Store, View, echo } from '../src/core.js'
import { layout } from '../src/render.js'

const size = 100000
const store = new Store(60, size)
const view = new View()
function row(i) {
  const open = 100 + 4 * Math.sin(i / 29)
  return { time: i * 60, open, low: open - 1, high: open + 1, close: open + Math.cos(i / 3) }
}
const rows = Array.from({ length: size }, (_, i) => row(i))
const batches = 30
function bench(name, count, fn) {
  const samples = []
  for (let batch = -5; batch < batches; batch++) {
    const start = performance.now()
    for (let op = 0; op < count; op++) fn()
    if (batch >= 0) samples.push((performance.now() - start) / count)
  }
  samples.sort((a, b) => a - b)
  const percentile = (p) => samples[Math.ceil(batches * p) - 1].toFixed(3)
  console.log(
    name,
    '| batch size',
    count,
    '| median',
    percentile(0.5),
    '| p95',
    percentile(0.95),
    'ms/op'
  )
}

console.log(process.version, process.platform, process.arch, '| 5 warmup batches, 30 measured')
bench('Load 100k', 1, () => store.history(rows))
let cursor = size
bench('Append at capacity', 100, () => store.push(row(cursor++)))
bench('Layout 1024 x 480', 100, () => layout(store, view, 1024, 480, 2))
let matches
bench('Compare 100k', 1, () => {
  matches = echo(store, store.bars.at(-2).time)
})
assert.equal(store.raw.length, size)
assert.equal(matches.matches.length, 3)
