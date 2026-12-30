import { createEffect, createMemo, createSignal, For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { useAppStore } from '../store/app'
import { useStatusStore } from '../store/status'
import { runCommand, getCommand } from '../core/commands'
import { Icon } from './Icons'
import { ENCODING_LABELS, EOL_LABELS } from '../core/defaults'
import { languageLabel, LANGUAGE_IDS } from '../core/languages'
import { useT } from '../core/i18n'
import { useActiveTabId, useTabs } from '../state/solid'

interface MenuItem {
  label: string
  value: string
  active?: boolean
}

interface StatusMenuProps {
  label: JSX.Element
  title: string
  items: MenuItem[]
  onPick: (value: string) => void
}

function StatusMenu(props: StatusMenuProps): JSX.Element {
  const [open, setOpen] = createSignal(false)
  let anchorEl: HTMLDivElement | undefined
  let triggerEl: HTMLButtonElement | undefined
  let menuEl: HTMLDivElement | undefined

  const closeMenu = (refocus = true): void => {
    setOpen(false)
    if (refocus) triggerEl?.focus()
  }

  // Clamp the upward-opening menu to the viewport so the right-most dock
  // entries (encoding, EOL) never paint off-screen.
  const positionMenu = (): void => {
    const menu = menuEl
    const anchor = anchorEl
    if (!menu || !anchor) return
    const anchorRect = anchor.getBoundingClientRect()
    const menuWidth = menu.offsetWidth
    const margin = 8
    const anchorCenter = anchorRect.left + anchorRect.width / 2
    const viewportLeft = Math.max(
      margin,
      Math.min(anchorCenter - menuWidth / 2, window.innerWidth - menuWidth - margin),
    )
    menu.style.left = `${viewportLeft - anchorRect.left}px`
    menu.style.right = 'auto'
    menu.style.transform = 'none'
  }

  const focusItem = (index: number): void => {
    const items = menuEl?.querySelectorAll<HTMLButtonElement>('.dock-menu-item')
    if (!items || !items.length) return
    const next = (index + items.length) % items.length
    items[next]?.focus()
  }

  const onMenuKeyDown = (event: KeyboardEvent): void => {
    const items = menuEl?.querySelectorAll<HTMLButtonElement>('.dock-menu-item')
    const current = document.activeElement as HTMLElement | null
    const currentIndex = items ? Array.from(items).indexOf(current as HTMLButtonElement) : -1
    switch (event.key) {
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        closeMenu()
        break
      case 'ArrowDown':
      case 'ArrowRight':
        event.preventDefault()
        focusItem(currentIndex < 0 ? 0 : currentIndex + 1)
        break
      case 'ArrowUp':
      case 'ArrowLeft':
        event.preventDefault()
        focusItem(currentIndex < 0 ? (items?.length ?? 1) - 1 : currentIndex - 1)
        break
      case 'Home':
        event.preventDefault()
        focusItem(0)
        break
      case 'End':
        event.preventDefault()
        focusItem((items?.length ?? 1) - 1)
        break
      default:
        break
    }
  }

  createEffect(
    () => open(),
    (isOpen) => {
      if (!isOpen) return
      const close = (e: MouseEvent): void => {
        if (anchorEl && !anchorEl.contains(e.target as Node)) setOpen(false)
      }
      document.addEventListener('mousedown', close)
      // The menu mounts with the Show; position and focus after first layout.
      const raf = requestAnimationFrame(() => {
        positionMenu()
        const items = menuEl?.querySelectorAll<HTMLButtonElement>('.dock-menu-item')
        const selected = menuEl?.querySelector<HTMLButtonElement>('.dock-menu-item.selected')
        ;(selected ?? items?.[0])?.focus()
      })
      window.addEventListener('resize', positionMenu)
      return () => {
        cancelAnimationFrame(raf)
        document.removeEventListener('mousedown', close)
        window.removeEventListener('resize', positionMenu)
      }
    },
  )

  return (
    <div class="dock-menu-anchor" ref={(node) => (anchorEl = node)}>
      <button
        type="button"
        class="dock-item"
        ref={(node) => (triggerEl = node)}
        title={props.title}
        aria-haspopup="menu"
        aria-expanded={open() ? 'true' : 'false'}
        onClick={() => setOpen(!open())}
      >
        {props.label}
      </button>
      <Show when={open()}>
        <div class="dock-menu" role="menu" ref={(node) => (menuEl = node)} onKeyDown={onMenuKeyDown}>
          <For each={props.items}>
            {(item) => (
              <button
                type="button"
                role="menuitemradio"
                aria-checked={item.active ? 'true' : 'false'}
                class={['dock-menu-item', { selected: item.active }]}
                onClick={() => {
                  setOpen(false)
                  props.onPick(item.value)
                  triggerEl?.focus()
                }}
              >
                <span>{item.label}</span>
                <Show when={item.active}>
                  <span class="dock-menu-check" aria-hidden="true">
                    ✓
                  </span>
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}

/**
 * The floating command dock at the bottom centre of the workbench. It carries
 * the palette trigger and only the essential telemetry: language, cursor,
 * encoding, line endings and the current git branch.
 */
export function StatusBar(): JSX.Element {
  const status = useStatusStore
  const tabs = useTabs()
  const activeTabId = useActiveTabId()
  const tab = createMemo(() => tabs().find((entry) => entry.id === activeTabId()))
  const gitBranch = createMemo(() => useStatusStore().gitBranch)
  const gitDirty = createMemo(() => useStatusStore().gitDirty)
  const t = useT()
  const paletteShortcut = createMemo(() => getCommand('view.commandPalette')?.shortcut ?? '')

  // Show the current branch of the repo the active file lives in.
  createEffect(
    () => tab()?.path ?? '',
    (path) => {
      if (!path) return
      void window.api.git
        ?.status(path)
        .then((result) => {
          useStatusStore.getState().set({
            gitBranch: result.status?.branch ?? '',
            gitDirty: result.status?.dirty ?? false,
          })
        })
        .catch(() => undefined)
    },
  )

  const encodings = createMemo(() =>
    Object.entries(ENCODING_LABELS).map(([value, label]) => ({
      label,
      value,
      active: tab()?.encoding === value,
    })),
  )

  const languages = createMemo(() =>
    LANGUAGE_IDS.map((id) => ({
      label: languageLabel(id),
      value: id,
      active: tab()?.language === id,
    })),
  )

  const eols = createMemo(() =>
    (Object.keys(EOL_LABELS) as string[]).map((eol) => ({
      label: EOL_LABELS[eol as keyof typeof EOL_LABELS],
      value: eol,
      active: tab()?.eol === eol,
    })),
  )

  const eolShort = createMemo(() => {
    const eol = tab()?.eol ?? '\n'
    return eol === '\r\n' ? 'CRLF' : eol === '\r' ? 'CR' : 'LF'
  })

  return (
    <footer class="statusbar" aria-label={t('a11y.statusBar')}>
      <button
        type="button"
        class="dock-command"
        title={t('cmd.view.commandPalette')}
        onClick={() => void runCommand('view.commandPalette')}
      >
        <Icon name="command" size={13} />
        <span>{t('cmd.view.commandPalette').replace(/…$/, '')}</span>
        <Show when={paletteShortcut()}>
          <kbd>{paletteShortcut()}</kbd>
        </Show>
      </button>

      <span class="dock-divider" aria-hidden="true" />

      <Show
        when={tab()}
        fallback={
          <span class="dock-item dock-muted" title={t('status.language')}>
            {t('status.plainText')}
          </span>
        }
      >
        <StatusMenu
          title={t('status.language')}
          label={languageLabel(tab()!.language)}
          items={languages()}
          onPick={(value) => {
            if (tab()) useAppStore.getState().updateTab(tab()!.id, { language: value })
          }}
        />
      </Show>

      <span class="dock-item dock-mono" title={t('status.cursorPosition')}>
        {t('status.position', { line: status().line, column: status().col })}
      </span>

      <Show when={tab()}>
        <StatusMenu
          title={t('status.encoding')}
          label={ENCODING_LABELS[tab()!.encoding] ?? tab()!.encoding}
          items={encodings()}
          onPick={(value) => {
            if (tab()) useAppStore.getState().updateTab(tab()!.id, { encoding: value })
          }}
        />
        <StatusMenu
          title={t('status.lineEnding')}
          label={<span class="dock-mono">{eolShort()}</span>}
          items={eols()}
          onPick={(value) => {
            if (tab()) useAppStore.getState().updateTab(tab()!.id, { eol: value as never })
          }}
        />
      </Show>

      <Show when={gitBranch()}>
        <span class="dock-item dock-git" title={t('status.gitBranch', { branch: gitBranch() })}>
          <Icon name="git" size={13} />
          <span class="dock-branch">{gitBranch()}</span>
          <Show when={gitDirty()}>
            <span class="dirty-dot" aria-hidden="true" />
          </Show>
        </span>
      </Show>
    </footer>
  )
}
