/**
 * Icon theme pack for FlintQode.
 *
 * Every theme recolours the shared shape library in `iconShapes.ts` and may
 * override a few shapes of its own. The looks are inspired by well known
 * open source icon sets and editor colour schemes - the origin of each look
 * is recorded in the `basedOn` field.
 *
 * Colours are plain `#rrggbb` strings so the renderer can hand them straight
 * to `fill` (or to `currentColor` by using the empty string plus
 * `monochrome: true`).
 *
 * Usage in the renderer:
 *   const theme = iconTheme(settings.iconTheme)
 *   const kind = iconKindFor(entry.name, entry.isDir)
 *   const d = theme.shapes?.[kind] ?? ICON_SHAPES[kind]
 *   const fill = theme.colors[kind]
 * The `none` theme returns empty colours, which is the signal to hide the
 * icon altogether.
 */
import type { IconKind } from './iconShapes'

export interface IconThemeEntry {
  id: string
  label: string
  /** Where the look comes from, e.g. "Seti UI (Apache-2.0)". */
  basedOn: string
  /** Colour per kind. */
  colors: Record<IconKind, string>
  /** Optional shape overrides for this theme (kind -> path data). */
  shapes?: Partial<Record<IconKind, string>>
  /** When true the theme draws plain monochrome shapes. */
  monochrome?: boolean
}

/* ------------------------------------------------------------------ *
 * Palette helpers
 * ------------------------------------------------------------------ */

/** The colour groups a theme has to fill in. */
interface PaletteSpec {
  /** Folder / folder-open. */
  folder: string
  /** Generic files and plain text. */
  file: string
  /** Source code. */
  code: string
  /** Markup (markdown, html, css, xml). */
  markup: string
  /** Structured data (json, yaml, sql, csv). */
  data: string
  /** Media (image, video, audio, font). */
  media: string
  /** Documents (pdf, office). */
  doc: string
  /** Everything else (config, archives, binaries, lock, docker, git). */
  misc: string
  /** Optional per language overrides. */
  langs?: Partial<Record<IconKind, string>>
}

/**
 * Expand the colour groups into a complete `Record<IconKind, string>`.
 * Every kind is listed explicitly so the compiler catches omissions.
 */
function buildColors(spec: PaletteSpec): Record<IconKind, string> {
  const lang = spec.langs ?? {}
  return {
    folder: spec.folder,
    'folder-open': spec.folder,
    file: spec.file,
    code: spec.code,
    text: spec.file,
    markdown: spec.markup,
    'markdown-file': spec.markup,
    data: spec.data,
    config: spec.misc,
    image: spec.media,
    video: spec.media,
    audio: spec.media,
    font: spec.media,
    archive: spec.misc,
    binary: spec.misc,
    pdf: spec.doc,
    spreadsheet: spec.data,
    presentation: spec.doc,
    java: lang.java ?? spec.code,
    kotlin: lang.kotlin ?? spec.code,
    go: lang.go ?? spec.code,
    rust: lang.rust ?? spec.code,
    python: lang.python ?? spec.code,
    cpp: lang.cpp ?? spec.code,
    csharp: lang.csharp ?? spec.code,
    php: lang.php ?? spec.code,
    ruby: lang.ruby ?? spec.code,
    swift: lang.swift ?? spec.code,
    sql: lang.sql ?? spec.data,
    shell: lang.shell ?? spec.code,
    html: lang.html ?? spec.markup,
    css: lang.css ?? spec.markup,
    json: lang.json ?? spec.data,
    yaml: lang.yaml ?? spec.data,
    xml: lang.xml ?? spec.markup,
    lock: spec.misc,
    docker: lang.docker ?? spec.misc,
    git: lang.git ?? spec.misc,
  }
}

/** All kinds share one colour. */
function mono(color: string): Record<IconKind, string> {
  const out = {} as Record<IconKind, string>
  const kinds: IconKind[] = [
    'folder',
    'folder-open',
    'file',
    'code',
    'text',
    'markdown',
    'data',
    'config',
    'image',
    'video',
    'audio',
    'font',
    'archive',
    'binary',
    'pdf',
    'spreadsheet',
    'presentation',
    'java',
    'kotlin',
    'go',
    'rust',
    'python',
    'cpp',
    'csharp',
    'php',
    'ruby',
    'swift',
    'sql',
    'shell',
    'html',
    'css',
    'json',
    'yaml',
    'xml',
    'markdown-file',
    'lock',
    'docker',
    'git',
  ]
  for (const kind of kinds) out[kind] = color
  return out
}

/* ------------------------------------------------------------------ *
 * Shape overrides
 * ------------------------------------------------------------------ */

/** A solid sheet with a cut off corner (Material "filled" look). */
const SOLID_PAGE = 'M5 2 L14 2 L19 7 L19 22 L5 22 Z M14 2 L14 7 L19 7 Z'

/** A solid folder. */
const SOLID_FOLDER = 'M2 6 L9 6 L11 8 L22 8 L22 20 L2 20 Z'

/** A solid, slightly opened folder. */
const SOLID_FOLDER_OPEN = 'M2 6 L9 6 L11 8 L21 8 L21 12 L6 12 L2 20 Z M5 12 L21 12 L18 20 L2 20 Z'

/**
 * A solid sheet with the code brackets cut out of it.
 * The brackets are drawn in the opposite winding direction so that the
 * default `nonzero` fill rule punches them out of the sheet.
 */
const SOLID_CODE =
  SOLID_PAGE +
  ' M10.2 8.8 L7.4 12 L10.2 15.2 L11.3 14.1 L9.5 12 L11.3 9.9 Z' +
  ' M12.7 9.9 L14.5 12 L12.7 14.1 L13.8 15.2 L16.6 12 L13.8 8.8 Z'

/** A solid sheet with four text lines cut out of it. */
const SOLID_TEXT =
  SOLID_PAGE +
  ' M8 9 L8 10.5 L16 10.5 L16 9 Z' +
  ' M8 12 L8 13.5 L16 13.5 L16 12 Z' +
  ' M8 15 L8 16.5 L16 16.5 L16 15 Z' +
  ' M8 18 L8 19.5 L12.5 19.5 L12.5 18 Z'

/** A solid sheet with a label cut out of it (PDF look). */
const SOLID_PDF = SOLID_PAGE + ' M8 9.5 L8 11 L14 11 L14 9.5 Z' + ' M8 13 L8 17.5 L16 17.5 L16 13 Z'

/** A solid picture frame with a punched out picture. */
const SOLID_IMAGE =
  'M3 4 L21 4 L21 20 L3 20 Z M5 6 L5 18 L19 18 L19 6 Z' + ' M5.6 17.6 L9.6 11.8 L12.6 15.4 L15.2 12.4 L18.6 17.6 Z'

/* ------------------------------------------------------------------ *
 * Themes
 * ------------------------------------------------------------------ */

export const ICON_THEMES: IconThemeEntry[] = [
  {
    id: 'seti',
    label: 'Seti UI',
    basedOn: 'Seti UI (Apache-2.0)',
    colors: buildColors({
      folder: '#519aba',
      file: '#cbcb41',
      code: '#cbcb41',
      markup: '#cbcb41',
      data: '#cbcb41',
      media: '#cbcb41',
      doc: '#cbcb41',
      misc: '#cbcb41',
      langs: {
        java: '#e37933',
        kotlin: '#a97bff',
        go: '#00add8',
        rust: '#dea584',
        python: '#3572a5',
        cpp: '#519aba',
        csharp: '#178600',
        php: '#4f5d95',
        ruby: '#cc3e44',
        swift: '#f05138',
        sql: '#e38c00',
        shell: '#89e051',
        html: '#e44c26',
        css: '#519aba',
        json: '#cbcb41',
        yaml: '#cb171e',
        xml: '#0060ac',
        docker: '#2496ed',
        git: '#f14e32',
      },
    }),
  },
  {
    id: 'material',
    label: 'Material Design',
    basedOn: 'Material Design Icons (Apache-2.0)',
    colors: buildColors({
      folder: '#90a4ae',
      file: '#bdbdbd',
      code: '#2196f3',
      markup: '#607d8b',
      data: '#4caf50',
      media: '#ff9800',
      doc: '#f44336',
      misc: '#9e9e9e',
      langs: {
        java: '#e76f00',
        kotlin: '#7f52ff',
        go: '#00add8',
        rust: '#dea584',
        python: '#3776ab',
        cpp: '#00599c',
        csharp: '#178600',
        php: '#777bb4',
        ruby: '#cc342d',
        swift: '#f05138',
        sql: '#e38c00',
        shell: '#89e051',
        html: '#e44c26',
        css: '#563d7c',
        json: '#fbc02d',
        yaml: '#cb171e',
        xml: '#0060ac',
        docker: '#2496ed',
        git: '#f14e32',
      },
    }),
  },
  {
    id: 'none',
    label: 'None (hide icons)',
    basedOn: 'No icons',
    colors: mono(''),
    monochrome: true,
  },
]

/** Look up a theme by id, falling back to the first theme. */
export function iconTheme(id: string): IconThemeEntry {
  return ICON_THEMES.find((theme) => theme.id === id) ?? ICON_THEMES[0]
}

/** All theme ids, in display order. */
export function iconThemeIds(): string[] {
  return ICON_THEMES.map((theme) => theme.id)
}
