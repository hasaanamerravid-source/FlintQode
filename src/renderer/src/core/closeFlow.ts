/**
 * The window-close sequence, kept out of the component so every ending can be
 * tested: save the dirty buffers, ask once when something still cannot be
 * saved, persist the session and always destroy the window.
 *
 * A rejected or stuck save must never leave the app open with no way out.
 */

export interface CloseFlowOptions {
  /** True while any tab still has unsaved changes. */
  hasDirty: () => boolean
  /** Save every dirty tab (may show a native Save As dialog). */
  saveAll: () => Promise<void> | void
  /** Persist session, crash trail and settings. */
  cleanup: () => Promise<void> | void
  /** Ask whether to discard the changes that could not be saved. */
  confirmDiscard: () => Promise<boolean>
  /** Destroy the native window. */
  destroy: () => void
  /** Called for a failed or timed-out step so the failure is still logged. */
  onError?: (stage: 'save' | 'cleanup' | 'destroy', error: unknown) => void
  /** 0 disables the save timeout (used when there is no dialog risk). */
  saveTimeoutMs?: number
  cleanupTimeoutMs?: number
}

export type CloseFlowResult = 'closed' | 'cancelled'

export const DEFAULT_SAVE_TIMEOUT_MS = 15_000
export const DEFAULT_CLEANUP_TIMEOUT_MS = 1_500

function withTimeout(task: () => Promise<void> | void, timeoutMs: number): Promise<'done' | 'timeout'> {
  const work = Promise.resolve().then(task)
  if (!timeoutMs || timeoutMs <= 0) {
    return work.then(
      () => 'done' as const,
      (error: unknown) => Promise.reject(error),
    )
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve('timeout'), timeoutMs)
    work.then(
      () => {
        clearTimeout(timer)
        resolve('done')
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

async function settle(
  stage: 'save' | 'cleanup',
  task: () => Promise<void> | void,
  timeoutMs: number,
  onError: CloseFlowOptions['onError'],
): Promise<void> {
  try {
    const result = await withTimeout(task, timeoutMs)
    if (result === 'timeout') onError?.(stage, new Error(`${stage} timed out`))
  } catch (error) {
    onError?.(stage, error)
  }
}

/**
 * Run the close sequence. Resolves `cancelled` only when the user explicitly
 * chose to keep the window open; every other path destroys the window.
 */
export async function runCloseFlow(options: CloseFlowOptions): Promise<CloseFlowResult> {
  const saveTimeout = options.saveTimeoutMs ?? DEFAULT_SAVE_TIMEOUT_MS
  const cleanupTimeout = options.cleanupTimeoutMs ?? DEFAULT_CLEANUP_TIMEOUT_MS

  await settle('save', options.saveAll, saveTimeout, options.onError)
  if (options.hasDirty()) {
    let discard = true
    try {
      discard = await options.confirmDiscard()
    } catch (error) {
      // A broken confirmation must not trap the user in an unclosable window.
      options.onError?.('cleanup', error)
      discard = true
    }
    if (!discard) return 'cancelled'
  }

  await settle('cleanup', options.cleanup, cleanupTimeout, options.onError)
  try {
    options.destroy()
  } catch (error) {
    options.onError?.('destroy', error)
  }
  return 'closed'
}
