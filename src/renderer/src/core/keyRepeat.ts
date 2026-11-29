/**
 * On slow hardware a held arrow key can leave queued `keydown` events behind
 * the renderer. Once the physical key is released those repeats must stop at
 * once, even if the webview still has stale events to deliver.
 */
const REPEAT_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'])

export class ArrowRepeatLatch {
  private readonly released = new Set<string>()

  /** Record a physical release so any queued repeats from that press are dropped. */
  noteKeyUp(key: string): void {
    if (REPEAT_KEYS.has(key)) this.released.add(key)
  }

  /** Focus or tab loss ends every press that could still be repeating. */
  releaseAll(): void {
    for (const key of REPEAT_KEYS) this.released.add(key)
  }

  /** Should this key event be swallowed because its release was already seen? */
  shouldIgnore(key: string, repeat: boolean): boolean {
    if (!REPEAT_KEYS.has(key)) return false
    if (!repeat) {
      this.released.delete(key)
      return false
    }
    return this.released.has(key)
  }
}
