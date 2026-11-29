import type { JSX } from '@solidjs/web'

export interface AppLogoProps {
  size?: number
  className?: string
  /** Kept for callers written for the old gradient mark. */
  monochrome?: boolean
}

/**
 * The FlintQode mark: three round strokes that form a soft "N".
 * It is drawn in one colour so it stays legible in both themes.
 */
export function AppLogo(props: AppLogoProps): JSX.Element {
  return (
    <svg
      class={props.className}
      width={props.size ?? 18}
      height={props.size ?? 18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="3.1"
      stroke-linecap="round"
      role="presentation"
      aria-hidden="true"
      style={{ display: 'inline-block', 'vertical-align': '-3px', flex: '0 0 auto' }}
    >
      <path d="M6.6 5.2V18.8" />
      <path d="M6.6 6.4 17.4 18.4" />
      <path d="M17.4 5.2V18.8" />
    </svg>
  )
}
