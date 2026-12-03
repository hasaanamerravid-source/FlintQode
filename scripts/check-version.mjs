#!/usr/bin/env node
/**
 * Verify every version reference against the single source of truth.
 *
 * `sync-version.mjs` writes the version; this script only reads. It is part of
 * `npm run check`, so a release cannot merge with an old version left in the
 * browser-preview fallback, the Snap manifest, the website or the release body.
 *
 * Usage: node scripts/check-version.mjs
 */

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expectedAssets } from './release-assets.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export function readVersionFile(base = root) {
  return readFileSync(resolve(base, 'VERSION'), 'utf8').trim().replace(/^v/, '')
}

function firstMatch(text, expression) {
  return text.match(expression)?.[1]
}

/**
 * Return one message per stale reference. `base` is the repository root, which
 * lets the tests run the check against a temporary copy.
 */
export function versionIssues(version, base = root) {
  const issues = []
  const read = (file) => {
    try {
      return readFileSync(resolve(base, file), 'utf8')
    } catch (error) {
      issues.push(`${file}: cannot read (${error.message})`)
      return ''
    }
  }
  const expect = (file, actual, label) => {
    if (actual !== version) issues.push(`${file}: ${label} is ${actual ?? 'missing'}, expected ${version}`)
  }

  const pkg = JSON.parse(read('package.json') || '{}')
  expect('package.json', pkg.version, 'version')

  const lock = JSON.parse(read('package-lock.json') || '{}')
  expect('package-lock.json', lock.version, 'version')
  expect('package-lock.json', lock.packages?.['']?.version, 'packages[""].version')

  expect('src-tauri/Cargo.toml', firstMatch(read('src-tauri/Cargo.toml'), /^version = "([^"]+)"/m), 'version')
  expect(
    'src-tauri/Cargo.lock',
    firstMatch(read('src-tauri/Cargo.lock'), /name = "flintqode"\nversion = "([^"]+)"/),
    'flintqode version',
  )
  expect('src-tauri/tauri.conf.json', JSON.parse(read('src-tauri/tauri.conf.json') || '{}').version, 'version')

  expect(
    'src/renderer/src/bridge.ts',
    firstMatch(read('src/renderer/src/bridge.ts'), /version: '([^']+)',\s*\n\s*build: 'dev'/),
    'browser-preview version',
  )

  expect('snap/snapcraft.yaml', firstMatch(read('snap/snapcraft.yaml'), /^version: '([^']+)'/m), 'version')

  const index = read('docs/index.html')
  expect('docs/index.html', firstMatch(index, /"softwareVersion": "([^"]+)"/), 'softwareVersion')
  if (!index.includes(`data-release-version>v${version}<`)) {
    issues.push(`docs/index.html: the release badge does not show v${version}`)
  }
  if (!index.includes(`Download v${version}`)) {
    issues.push(`docs/index.html: the download label does not show v${version}`)
  }

  const versions = read('docs/versions.html')
  if (!versions.includes(`data-release-version>v${version}<`)) {
    issues.push(`docs/versions.html: the current release badge does not show v${version}`)
  }

  const whatsNew = read('docs/whats-new.html')
  if (!whatsNew.includes(`FlintQode ${version}`)) {
    issues.push(`docs/whats-new.html: the release heading does not show ${version}`)
  }
  if (!whatsNew.includes(`Download ${version}`)) {
    issues.push(`docs/whats-new.html: the download label does not show ${version}`)
  }

  const downloads = read('docs/downloads.html')
  if (!downloads.includes(`FlintQode ${version}`)) {
    issues.push(`docs/downloads.html: the download heading does not show ${version}`)
  }

  const requirements = read('docs/requirements.html')
  if (!requirements.includes(`Installer sizes for v${version}`)) {
    issues.push(`docs/requirements.html: the installer table does not show v${version}`)
  }
  for (const name of expectedAssets(version)) {
    if (!name.includes(version)) continue
    if (!requirements.includes(name)) {
      issues.push(`docs/requirements.html: the installer table is missing ${name}`)
    }
  }

  const changelog = read('CHANGELOG.md')
  if (!changelog.includes(`## [${version}]`)) {
    issues.push(`CHANGELOG.md: there is no section for ${version}`)
  }

  const workflow = read('.github/workflows/build.yml')
  if (!workflow.includes(`FlintQode v${version} —`)) {
    issues.push(`.github/workflows/build.yml: the release body does not start with FlintQode v${version}`)
  }

  return issues
}

function main() {
  const version = readVersionFile()
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    console.error(`FAIL VERSION has an unexpected format: ${version}`)
    process.exitCode = 1
    return
  }

  const issues = versionIssues(version)
  if (issues.length > 0) {
    for (const issue of issues) console.error(`FAIL ${issue}`)
    process.exitCode = 1
    return
  }
  console.log(`ok   every version reference is ${version}`)
}

const invoked = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invoked) main()
