import type { JSX } from '@solidjs/web'
import iconUrl from '../../../../src-tauri/icons/128x128.png'
import { FlintMark } from './FlintMark'

export interface AppLogoProps {
  size?: number
  className?: string
  /**
   * 'glyph' (default) renders the theme-aware vector mark for chrome such
   * as the title bar. 'icon' renders the shipped app-icon tile for surfaces
   * that should show the actual OS icon (About, welcome hero).
   */
  variant?: 'glyph' | 'icon'
}

/** The canonical FlintQode mark, at an exact pixel size everywhere. */
export function AppLogo(props: AppLogoProps): JSX.Element {
  const size = () => props.size ?? 18
  if (props.variant === 'icon') {
    return (
      <img
        class={props.className}
        src={iconUrl}
        width={size()}
        height={size()}
        alt=""
        aria-hidden="true"
        draggable={false}
        style={{
          display: 'block',
          width: `${size()}px`,
          height: `${size()}px`,
          flex: '0 0 auto',
          'object-fit': 'contain',
        }}
      />
    )
  }
  return <FlintMark class={props.className} size={size()} />
}
