import type { Delivery } from './media'

export interface Reading {
  fps: number
  mean: number
  p95: number
  long: number
  count: number
  updates: number
  transfer: number | null
  progress: number
  delivery: Delivery
}

// Development only. Clock intervals and new source frames are separate measurements.
export class Meter {
  private intervals = new Float64Array(180)
  private length = 0
  private cursor = 0
  private previous = 0
  private lastCount = 0
  private changes: number[] = []
  private bytes: number | null = null
  private resource?: PerformanceObserver
  private lastPublish = 0
  listeners = new Set<() => void>()
  reading: Reading | null = null

  reset(urls: string[]) {
    this.dispose()
    this.reading = null
    this.length = this.cursor = this.previous = this.lastCount = this.lastPublish = 0
    this.changes = []
    this.bytes = null
    const allowed = new Set(urls.map(url => new URL(url, location.href).href))
    if (typeof PerformanceObserver === 'undefined') return
    this.resource = new PerformanceObserver(list => {
      for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
        if (allowed.has(entry.name)) this.bytes = (this.bytes ?? 0) + entry.transferSize
      }
    })
    this.resource.observe({ type: 'resource' })
  }

  tick(now: number, delivery: Delivery, progress: number) {
    if (document.hidden) { this.previous = 0; return }
    if (this.previous) {
      this.intervals[this.cursor] = now - this.previous
      this.cursor = (this.cursor + 1) % this.intervals.length
      this.length = Math.min(this.length + 1, this.intervals.length)
    }
    this.previous = now
    if (delivery.presentations !== this.lastCount) {
      this.changes.push(now)
      this.lastCount = delivery.presentations
    }
    while (this.changes.length && this.changes[0] <= now - 1000) this.changes.shift()
    if (!this.length || now - this.lastPublish < 250 || !this.listeners.size) return
    this.lastPublish = now
    const times = Array.from(this.intervals.subarray(0, this.length)).sort((a, b) => a - b)
    const mean = times.reduce((a, b) => a + b, 0) / times.length
    this.reading = { fps: 1000 / mean, mean, p95: times[Math.ceil(times.length * 0.95) - 1],
      long: times.filter(t => t > 33.33).length, count: this.length, updates: this.changes.length,
      transfer: this.bytes, progress, delivery: { ...delivery } }
    for (const notify of this.listeners) notify()
  }

  dispose() { this.resource?.disconnect() }
}
