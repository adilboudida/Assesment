export interface Candle {
  /** UTC Unix seconds at the start of the interval */
  time: number
  open: number
  high: number
  low: number
  close: number
  revision?: number
  /** Set false for a forming snapshot. Finalization requires a higher revision. */
  final?: boolean
}
export type Status =
  'append' | 'replace' | 'backfill' | 'correction' | 'expired' | 'duplicate' | 'conflict' | 'stale'
export type Theme = 'light' | 'dark'
export interface Options {
  /** Defaults to light. The host decides how to follow system preferences. */
  theme?: Theme
  interval?: number
  capacity?: number
  precision?: number
  onSelect?: (time: number) => void
  /** Called after an Escape key reset. */
  onReset?: () => void
  onRender?: (metrics: {
    milliseconds: number
    visible: number
    integrity: Integrity
    retained: number
    following: boolean
  }) => void
}
export interface Integrity {
  /** Base intervals in the visible time range. */
  expected: number
  received: number
  missing: number
  /** Visible candles containing at least one affected interval. */
  backfilled: number
  corrected: number
}
export interface WindowSlot {
  time: number
  status: 'complete' | 'forming' | 'outside' | 'missing' | 'nonpositive'
  received: number
  expected: number
}
export interface Comparison {
  start: number
  end: number
  target: number[]
  eligible: number
  excluded: number
  matches: Array<{ time: number; i: number; error: number; path: number[]; outcome: number }>
}
export interface Chart {
  setData(rows: Iterable<Candle>): void
  update(row: Candle): Status
  setTimeframe(seconds: number): void
  setIntegrity(enabled: boolean): void
  setTheme(theme: Theme): void
  windowInfo(end?: number): WindowSlot[]
  previousComplete(end?: number): number | null
  compare(end?: number): Comparison | null
  /** Highlight a match or the target. Set preserveView to keep the current zoom and position. */
  focusMatch(index?: number | null, options?: { preserveView?: boolean }): boolean
  reset(): void
  /** Multiply the visible time span by a positive factor. Values below 1 zoom in. */
  zoom(factor: number): void
  resize(width?: number, height?: number): void
  destroy(): void
}
export declare function createChart(host: HTMLElement, options?: Options): Chart
