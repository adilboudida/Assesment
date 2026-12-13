// Compile-only example. Resolve the public package entry, never the internals.
import { createChart, type Candle, type Status, type Integrity, type WindowSlot } from 'mychart-canvas'

export function mount(host: HTMLElement, history: Candle[], report: (stats: Integrity) => void) {
  const chart = createChart(host, {
    interval: 60,
    theme: 'light',
    onRender: ({ integrity }) => report(integrity),
    onSelect(time) {
      const result = chart.compare(time)
      if (result?.matches.length) chart.focusMatch(0)
    },
  })
  chart.setData(history)
  return {
    push: (bar: Candle): Status => chart.update(bar),
    inspect: (time: number): WindowSlot[] => chart.windowInfo(time),
    previous: (time: number): number | null => chart.previousComplete(time),
    returnToTarget: (): boolean => chart.focusMatch(),
    zoomIn: () => chart.zoom(0.8),
    setDark: (dark: boolean) => chart.setTheme(dark ? 'dark' : 'light'),
    destroy: () => chart.destroy(),
  }
}
