/**
 * The translation catalogue check.
 *
 *   node scripts/i18n.mjs check    validate the English catalogue
 *   node scripts/i18n.mjs keys     print the number of messages
 *
 * The interface ships in English only. The English catalogue
 * (`src/shared/i18n/en.ts`) is the source of truth; keeping it valid is what
 * stops a raw key or an empty label from reaching the interface.
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const enFile = resolve(root, 'src', 'shared', 'i18n', 'en.ts')

/** Read the English catalogue out of the TypeScript source. */
function readEnglish() {
  const source = readFileSync(enFile, 'utf8')
  const start = source.indexOf('export const en = {')
  const end = source.indexOf('} as const')
  if (start < 0 || end < 0) throw new Error('no English catalogue found in ' + enFile)
  const body = source.slice(start, end)
  const entries = []
  const re = /^\s{2}'([^']+)':\s*'((?:[^'\\]|\\.)*)',?\s*$/gm
  let match
  while ((match = re.exec(body))) {
    entries.push([match[1], match[2].replace(/\\'/g, "'").replace(/\\\\/g, '\\')])
  }
  if (!entries.length) throw new Error('no messages found in ' + enFile)
  return entries
}

const english = readEnglish()

function check() {
  const problems = []
  const seen = new Set()
  for (const [key, value] of english) {
    if (seen.has(key)) problems.push(`duplicate key: ${key}`)
    seen.add(key)
    if (!value.trim()) problems.push(`empty value: ${key}`)
    const open = (value.match(/\{\{/g) ?? []).length
    const close = (value.match(/\}\}/g) ?? []).length
    if (open !== close) problems.push(`unbalanced placeholder: ${key}`)
  }
  if (problems.length) {
    for (const problem of problems) console.error('FAIL ' + problem)
    process.exit(1)
  }
  console.log(`ok ${english.length} messages in the English catalogue`)
}

const action = process.argv[2] ?? 'check'
if (action === 'check') {
  check()
} else if (action === 'keys') {
  console.log(english.length)
} else {
  console.error('unknown command: ' + action)
  process.exit(1)
}
