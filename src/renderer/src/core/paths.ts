/**
 * Path identity helpers.
 *
 * Windows and macOS treat paths case-insensitively by default; Linux does not.
 * Lower-casing unconditionally made `README.md` and `readme.md` the same tab on
 * a case-sensitive filesystem, so the comparison is platform-aware.
 */
export const caseInsensitivePaths = typeof navigator !== 'undefined' && /Windows|Mac/i.test(navigator.userAgent)

/** The form of a path used for comparisons in maps and tab lists. */
export function pathKey(path: string): string {
  return caseInsensitivePaths ? path.toLowerCase() : path
}

/** Whether two paths refer to the same file on this platform. */
export function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  return Boolean(a) && Boolean(b) && pathKey(a as string) === pathKey(b as string)
}
