/**
 * Registers the loader, so that the unit tests can import the sources of the
 * project directly.
 *
 *   node --import ./scripts/register-ts.mjs --test tests/*.test.mts
 *
 * Node 26 exposes `registerHooks()`, which runs the hooks on the same thread.
 * On older releases `module.register()` is used; it runs the hooks on a
 * separate thread. `ts-hook.mjs` provides synchronous `resolve`/`load` hooks.
 *
 * The namespace import matters: a named import of `registerHooks` fails on
 * releases that do not export it, before the fallback can run.
 */
import * as nodeModule from 'node:module'

if (typeof nodeModule.registerHooks === 'function') {
  const { resolve, load } = await import('./ts-hook.mjs')
  nodeModule.registerHooks({ resolve, load })
} else {
  nodeModule.register('./ts-hook.mjs', import.meta.url)
}
