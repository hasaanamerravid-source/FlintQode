/**
 * A small loader that lets Node run the TypeScript sources of the project
 * directly, without a build step.
 *
 * It does three things:
 *
 * 1. It resolves the path aliases of the project (`@shared/*`, `@/*`) and the
 *    imports that have no file extension.
 * 2. It transpiles TypeScript with esbuild. TypeScript 7 exposes no
 *    `transpileModule`; the `typescript` package is used for type checking,
 *    esbuild for the syntax transform.
 * 3. It turns a JSON file into an ES module, so that the catalogues of the
 *    translation can be imported the same way the bundler does it.
 *
 * The hook is registered by `scripts/register-ts.mjs`.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve as resolvePath } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { transformSync } from 'esbuild'

const root = resolvePath(dirname(fileURLToPath(import.meta.url)), '..')

/** The aliases of the project, the same as in vite.config.ts. */
const ALIASES = [
  ['@shared/', resolvePath(root, 'src', 'shared') + '/'],
  ['@/', resolvePath(root, 'src', 'renderer', 'src') + '/'],
]

/** The files that are tried when a file is imported without an extension. */
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.mjs', '.js', '.json']

/** Find the file of an import that has no extension. */
function findFile(base) {
  if (existsSync(base)) {
    try {
      if (statSync(base).isDirectory()) return findFile(resolvePath(base, 'index'))
    } catch {
      /* not a file */
    }
    return base
  }
  for (const extension of EXTENSIONS) {
    const candidate = base + extension
    if (existsSync(candidate)) return candidate
  }
  for (const extension of EXTENSIONS) {
    const candidate = resolvePath(base, 'index' + extension)
    if (existsSync(candidate)) return candidate
  }
  return null
}

/** Resolve an import to a file on disk. */
export function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') || specifier.startsWith('/')) {
    const parentPath = context.parentURL ? fileURLToPath(context.parentURL) : resolvePath(root, 'index.js')
    const found = findFile(resolvePath(dirname(parentPath), specifier))
    if (found) return { url: pathToFileURL(found).href, shortCircuit: true }
  }
  for (const [prefix, target] of ALIASES) {
    if (specifier.startsWith(prefix)) {
      const found = findFile(target + specifier.slice(prefix.length))
      if (found) return { url: pathToFileURL(found).href, shortCircuit: true }
    }
  }
  return nextResolve(specifier, context)
}

/** Load a file: JSON becomes a module, TypeScript is transpiled. */
export function load(url, context, nextLoad) {
  if (!url.startsWith('file:')) return nextLoad(url, context)

  if (url.endsWith('.json')) {
    const source = readFileSync(fileURLToPath(url), 'utf8')
    return { format: 'module', source: `export default ${source};\n`, shortCircuit: true }
  }

  // Stylesheets are imported for their side effects in the renderer. The unit
  // tests do not render CSS, so an empty module is enough.
  if (url.endsWith('.css')) {
    return { format: 'module', source: '', shortCircuit: true }
  }

  if (/\.(ts|tsx|mts)$/.test(url)) {
    const file = fileURLToPath(url)
    const source = readFileSync(file, 'utf8')
    const result = transformSync(source, {
      loader: url.endsWith('.tsx') ? 'tsx' : 'ts',
      format: 'esm',
      target: 'es2022',
      jsx: 'automatic',
      sourcefile: file,
      sourcemap: 'inline',
      tsconfigRaw: {
        compilerOptions: {
          esModuleInterop: true,
          allowSyntheticDefaultImports: true,
          resolveJsonModule: true,
        },
      },
    })
    return { format: 'module', source: result.code, shortCircuit: true }
  }

  return nextLoad(url, context)
}
