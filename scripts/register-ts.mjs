/**
 * Registers the loader, so that the unit tests can import the sources of the
 * project directly.
 *
 *   node --import ./scripts/register-ts.mjs --test tests/*.test.mts
 *
 * Node 26 exposes `registerHooks()`, which runs the hooks on the same thread.
 * On older releases `module.register()` is used; it runs the hooks on a
 * separate thread. `ts-hook.mjs` provides synchronous `resolve`/`load` hooks.
 */
import { register, registerHooks } from 'node:module'

if (typeof registerHooks === 'function') {
  const { resolve, load } = await import('./ts-hook.mjs')
  registerHooks({ resolve, load })
} else {
  register('./ts-hook.mjs', import.meta.url)
}
