import { For } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { useAppStore } from '../store/app'

export function Toasts(): JSX.Element {
  return (
    <div class="toast-stack" role="status" aria-live="polite" aria-atomic="false">
      <For each={useAppStore().toasts}>
        {(toast) => (
          <button
            type="button"
            class={['toast', toast.kind]}
            role={toast.kind === 'error' ? 'alert' : undefined}
            onClick={() => useAppStore.getState().dismissToast(toast.id)}
          >
            {toast.message}
          </button>
        )}
      </For>
    </div>
  )
}
