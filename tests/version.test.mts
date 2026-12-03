/**
 * A release must not leave an old version behind in the app or on the site.
 * `scripts/check-version.mjs` is the non-mutating half of `sync-version.mjs`
 * and runs in the normal `npm run check` gate.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { readVersionFile, versionIssues } from '../scripts/check-version.mjs'

const root = resolve(import.meta.dirname, '..')
const version = readVersionFile(root)

test('every version reference matches VERSION', () => {
  assert.match(version, /^\d+\.\d+\.\d+$/)
  assert.deepEqual(versionIssues(version, root), [])
})

test('the version check names the app and website when a release is stale', () => {
  const issues = versionIssues('0.0.0', root)
  assert.ok(
    issues.some((issue) => issue.startsWith('package.json:')),
    issues.join('\n'),
  )
  assert.ok(
    issues.some((issue) => issue.startsWith('src/renderer/src/bridge.ts:')),
    issues.join('\n'),
  )
  assert.ok(
    issues.some((issue) => issue.startsWith('snap/snapcraft.yaml:')),
    issues.join('\n'),
  )
  assert.ok(
    issues.some((issue) => issue.startsWith('docs/index.html:')),
    issues.join('\n'),
  )
  assert.ok(
    issues.some((issue) => issue.startsWith('docs/requirements.html:')),
    issues.join('\n'),
  )
})
