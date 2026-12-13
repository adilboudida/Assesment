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
export interface Options {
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
  windowInfo(end?: number): WindowSlot[]
  previousComplete(end?: number): number | null
  compare(end?: number): Comparison | null
  /** Show a zero-based match and its outcome, or omit the index to show the target. */
  focusMatch(index?: number | null): boolean
  reset(): void
  resize(width?: number, height?: number): void
  destroy(): void
}
export declare function createChart(host: HTMLElement, options?: Options): Chart
