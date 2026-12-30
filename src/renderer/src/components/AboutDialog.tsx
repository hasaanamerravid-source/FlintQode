import { createEffect, createMemo, createSignal, For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { useAppStore } from '../store/app'
import { Modal } from './Modal'
import { AppLogo } from './AppLogo'
import { useT } from '../core/i18n'
import type { AppInfo } from '@shared/types'

/** The libraries the application is built with. */
const BUILT_WITH = ['Tauri 2', 'Rust', 'SolidJS 2', 'CodeMirror 6', 'marked', 'diff', 'DOMPurify']

/** The applications the idea comes from. */
const INSPIRED_BY = [
  { name: 'Windows Notepad', what: 'simple text editing' },
  { name: 'Notepad++', what: 'code editing' },
]

export function AboutDialog(): JSX.Element {
  const open = createMemo(() => useAppStore().aboutOpen)
  const [info, setInfo] = createSignal<AppInfo | null>(null)
  const t = useT()

  createEffect(
    () => open(),
    (isOpen) => {
      if (isOpen) void window.api.info().then(setInfo)
    },
  )

  const close = (): void => useAppStore.getState().setDialog('about', false)

  return (
    <Show when={open()}>
      <Modal title={t('dialog.about.title')} onClose={close}>
        <div class="about-panel">
          <div class="about-hero">
            <AppLogo size={46} variant="icon" />
            <div>
              <h2>FlintQode</h2>
              <p class="hint">{t('app.description')}</p>
            </div>
          </div>

          <dl class="about-facts">
            <div>
              <dt>{t('common.version')}</dt>
              <dd>
                {info()?.version ?? '…'}
                {info()?.build ? ` (${info()!.build})` : ''}
              </dd>
            </div>
            <div>
              <dt>Commit</dt>
              <dd>
                <code>{info()?.commit ?? '…'}</code>
              </dd>
            </div>
            <div>
              <dt>Tauri</dt>
              <dd>{info()?.tauri ?? '…'}</dd>
            </div>
            <div>
              <dt>WebView</dt>
              <dd>{info()?.webview ?? '…'}</dd>
            </div>
            <div>
              <dt>Runtime</dt>
              <dd>{info()?.runtime ?? '…'}</dd>
            </div>
            <div>
              <dt>{t('common.platform')}</dt>
              <dd>{info()?.platform ?? '…'}</dd>
            </div>
          </dl>

          <section class="about-section">
            <h3>{t('dialog.about.builtWith')}</h3>
            <p class="about-tags">
              <For each={BUILT_WITH}>{(item) => <span>{item}</span>}</For>
            </p>
          </section>

          <section class="about-section">
            <h3>{t('dialog.about.inspiredBy')}</h3>
            <ul class="about-languages">
              <For each={INSPIRED_BY}>
                {(entry) => (
                  <li>
                    <span class="name">{entry.name}</span>
                    <span class="native">{entry.what}</span>
                  </li>
                )}
              </For>
            </ul>
          </section>

          <p class="hint about-license">
            {t('dialog.about.license')} {t('dialog.about.noTelemetry')}
          </p>
        </div>
      </Modal>
    </Show>
  )
}
