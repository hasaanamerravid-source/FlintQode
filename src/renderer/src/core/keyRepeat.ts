/**
 * On slow hardware a held arrow key can leave queued `keydown` events behind
 * the renderer. Once the physical key is released those repeats must stop at
 * once, even if the webview still has stale events to deliver.
 *
 * `keyup` can sit behind already-queued repeats, so we also drop repeats that
 * are clearly stale (their timestamp is far behind "now"). The threshold is
 * conservative: real held-key repeats arrive quickly.
 */
const REPEAT_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'])
const STALE_REPEAT_MS = 90

export class ArrowRepeatLatch {
  private readonly released = new Set<string>()

  noteKeyUp(key: string): void {
    if (REPEAT_KEYS.has(key)) this.released.add(key)
  }

  releaseAll(): void {
    for (const key of REPEAT_KEYS) this.released.add(key)
  }

  shouldIgnore(key: string, repeat: boolean, timeStamp?: number, now: number = performance.now()): boolean {
    if (!REPEAT_KEYS.has(key)) return false
    if (!repeat) {
      this.released.delete(key)
      return false
    }
    if (this.released.has(key)) return true
    if (typeof timeStamp === 'number' && timeStamp > 0) {
      const age = now - timeStamp
      // Drop this event only. Every other queued repeat is just as old (or
      // older), while a key that is still genuinely held resumes with fresh
      // timestamps once the queue catches up.
      if (age > STALE_REPEAT_MS) return true
    }
    return false
  }
}
