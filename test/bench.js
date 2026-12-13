import { Store, View, echo } from '../src/core.js'
import { layout } from '../src/render.js'
const s = new Store(),
  v = new View()
const row = (i) => ({ time: i * 60, open: 10, low: 8, high: 12, close: 9 + (i % 3) })
function bench(name, n, fn) {
  const t = performance.now()
  for (let i = 0; i < n; i++) fn(i)
  console.log(name, ((performance.now() - t) / n).toFixed(3), 'ms/op')
}
const a = Array.from({ length: 100000 }, (_, i) => row(i))
bench('load 100k', 1, () => s.history(a))
bench('at-capacity append', 1000, (i) => s.push(row(100000 + i)))
bench('viewport', 1000, () => layout(s, v, 1024, 480, 2))
bench('echo', 3, () => echo(s, s.bars.at(-2).time))
