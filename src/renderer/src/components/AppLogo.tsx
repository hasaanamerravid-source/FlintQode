import type { JSX } from '@solidjs/web'
import logoUrl from '../../../../src-tauri/icons/64x64.png'

export interface AppLogoProps {
  size?: number
  className?: string
}

/** The canonical FlintQode mark, used at an exact pixel size everywhere. */
export function AppLogo(props: AppLogoProps): JSX.Element {
  const size = () => props.size ?? 18
  return (
    <img
      class={props.className}
      src={logoUrl}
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
