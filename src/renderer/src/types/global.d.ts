import type { FlintQodeApi } from '@shared/api'

declare module '*.css' {
  const content: string
  export default content
}

declare module '*.png' {
  const src: string
  export default src
}

declare global {
  interface Window {
    api: FlintQodeApi
  }
}

export {}
