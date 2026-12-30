import type { JSX } from '@solidjs/web'

export interface FlintMarkProps {
  size?: number
  class?: string
  title?: string
}

/*
 * The FlintQode brand mark: chiseled amber code brackets around a light
 * slash — the same geometry as the generated app icon, as a resolution
 * independent glyph for the chrome. Colours follow the active theme via
 * tokens so the mark stays correct on both dark and light title bars.
 *
 * Geometry is authored on the 1024 icon grid; the tight viewBox keeps the
 * wide `</>` centred and large inside a square box.
 */
const LEFT = '196 512 392 316 452 376 322 512 452 648 392 708'
const RIGHT = '828 512 632 316 572 376 702 512 572 648 632 708'
const SLASH = '523.6 402.8 475.6 626.8 524.4 637.2 572.4 413.2'

export function FlintMark(props: FlintMarkProps): JSX.Element {
  const size = () => props.size ?? 18
  return (
    <svg
      class={props.class}
      width={size()}
      height={size()}
      viewBox="134 268 756 488"
      fill="none"
      role={props.title ? 'img' : 'presentation'}
      aria-label={props.title}
      aria-hidden={props.title ? undefined : 'true'}
      style={{ display: 'block', flex: '0 0 auto' }}
    >
      {props.title ? <title>{props.title}</title> : null}
      <g transform="translate(512 512) scale(1.12) translate(-512 -512)">
        <polygon points={LEFT} fill="var(--accent)" />
        <polygon points={RIGHT} fill="var(--accent)" />
        <polygon points={SLASH} fill="var(--fg-bright)" />
      </g>
    </svg>
  )
}
