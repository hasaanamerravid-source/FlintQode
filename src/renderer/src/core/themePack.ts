/**
 * Theme pack: a large collection of open source derived editor colour themes.
 *
 * Every palette in this file re-implements a well known community theme
 * (Material, Dracula, Nord, Gruvbox, Catppuccin, Solarized, ...).  The
 * originals are MIT licensed; the `basedOn` field records where a palette
 * comes from so the credits stay visible in the settings gallery.
 *
 * This file is pure data on purpose: no CodeMirror import lives here.  The
 * wiring in `syntaxThemes.ts` turns these palettes into a `HighlightStyle`.
 */

/** A single theme of the pack: editor chrome colours plus token colours. */
export interface ThemePackEntry {
  id: string
  label: string
  /** 'Dark' | 'Light' | 'Contrast' */
  group: 'Dark' | 'Light' | 'Contrast'
  dark: boolean
  /** Where the palette comes from (e.g. "Material (MIT)"). */
  basedOn: string
  editor: {
    background: string
    foreground: string
    caret: string
    selection: string
    activeLine: string
    gutterBackground: string
    gutterForeground: string
    activeGutterForeground: string
    matchingBracket: string
    searchMatch: string
    indentGuide: string
    comment: string
    lineNumber: string
  }
  tokens: {
    keyword: string
    string: string
    comment: string
    number: string
    function: string
    type: string
    tag: string
    property: string
    operator: string
    constant: string
    variable: string
    punctuation: string
    heading: string
    emphasis: string
    strong: string
    link: string
    invalid: string
  }
}

/** Every theme of the pack. */
export const THEME_PACK: ThemePackEntry[] = [
  {
    id: 'dracula',
    label: 'Dracula',
    group: 'Dark',
    dark: true,
    basedOn: 'Dracula by Zeno Rocha (MIT)',
    editor: {
      background: '#282A36',
      foreground: '#F8F8F2',
      caret: '#F8F8F0',
      selection: '#44475A',
      activeLine: '#343746',
      gutterBackground: '#282A36',
      gutterForeground: '#6D8A88',
      activeGutterForeground: '#F8F8F2',
      matchingBracket: '#BD93F9',
      searchMatch: '#FFB86C',
      indentGuide: '#3B3F51',
      comment: '#6272A4',
      lineNumber: '#6D8A88',
    },
    tokens: {
      keyword: '#ff79c6',
      string: '#f1fa8c',
      comment: '#6272a4',
      number: '#bd93f9',
      function: '#50fa7b',
      type: '#ffb86c',
      tag: '#ff79c6',
      property: '#66d9ef',
      operator: '#ff79c6',
      constant: '#bd93f9',
      variable: '#f8f8f2',
      punctuation: '#f8f8f2',
      heading: '#bd93f9',
      emphasis: '#f8f8f2',
      strong: '#f1fa8c',
      link: '#66d9ef',
      invalid: '#ff5555',
    },
  },
  {
    id: 'monokai',
    label: 'Monokai',
    group: 'Dark',
    dark: true,
    basedOn: 'Monokai by Wimer / Sublime Text (MIT)',
    editor: {
      background: '#272822',
      foreground: '#F8F8F2',
      caret: '#F8F8F0',
      selection: '#49483E',
      activeLine: '#373831',
      gutterBackground: '#272822',
      gutterForeground: '#90908A',
      activeGutterForeground: '#C2C2BF',
      matchingBracket: '#49483E',
      searchMatch: '#6A6A5E',
      indentGuide: '#464741',
      comment: '#75715E',
      lineNumber: '#90908A',
    },
    tokens: {
      keyword: '#f92672',
      string: '#e6db74',
      comment: '#75715e',
      number: '#ae81ff',
      function: '#a6e22e',
      type: '#66d9ef',
      tag: '#f92672',
      property: '#a6e22e',
      operator: '#f92672',
      constant: '#ae81ff',
      variable: '#f8f8f2',
      punctuation: '#f8f8f2',
      heading: '#a6e22e',
      emphasis: '#f8f8f2',
      strong: '#e6db74',
      link: '#ae81ff',
      invalid: '#f92672',
    },
  },
  {
    id: 'nord',
    label: 'Nord',
    group: 'Dark',
    dark: true,
    basedOn: 'Nord by Arctic Ice Studio (MIT)',
    editor: {
      background: '#2e3440',
      foreground: '#d8dee9',
      caret: '#f8f8f0',
      selection: '#434c5e',
      activeLine: '#3b4252',
      gutterBackground: '#2e3440',
      gutterForeground: '#4c566a',
      activeGutterForeground: '#d8dee9',
      matchingBracket: '#eceff4',
      searchMatch: '#88c0d0',
      indentGuide: '#3b4252',
      comment: '#4c566a',
      lineNumber: '#4c566a',
    },
    tokens: {
      keyword: '#81a1c1',
      string: '#a3be8c',
      comment: '#4c566a',
      number: '#b48ead',
      function: '#8fbcbb',
      type: '#8fbcbb',
      tag: '#bf616a',
      property: '#8fbcbb',
      operator: '#81a1c1',
      constant: '#b48ead',
      variable: '#d8dee9',
      punctuation: '#81a1c1',
      heading: '#b48ead',
      emphasis: '#d8dee9',
      strong: '#ebcb8b',
      link: '#b48ead',
      invalid: '#bf616a',
    },
  },
  {
    id: 'solarized-dark',
    label: 'Solarized Dark',
    group: 'Dark',
    dark: true,
    basedOn: 'Solarized Dark by Ethan Schoonover (MIT)',
    editor: {
      background: '#002B36',
      foreground: '#839496',
      caret: '#D30102',
      selection: '#004454',
      activeLine: '#073642',
      gutterBackground: '#002B36',
      gutterForeground: '#586E75',
      activeGutterForeground: '#93A1A1',
      matchingBracket: '#073642',
      searchMatch: '#0A4E5C',
      indentGuide: '#073642',
      comment: '#586E75',
      lineNumber: '#586E75',
    },
    tokens: {
      keyword: '#859900',
      string: '#2AA198',
      comment: '#586E75',
      number: '#D33682',
      function: '#268BD2',
      type: '#859900',
      tag: '#268BD2',
      property: '#268BD2',
      operator: '#859900',
      constant: '#CB4B16',
      variable: '#268BD2',
      punctuation: '#93A1A1',
      heading: '#268BD2',
      emphasis: '#839496',
      strong: '#93A1A1',
      link: '#268BD2',
      invalid: '#DC322F',
    },
  },
  {
    id: 'gruvbox-dark',
    label: 'Gruvbox Dark',
    group: 'Dark',
    dark: true,
    basedOn: 'Gruvbox by morhetz (MIT)',
    editor: {
      background: '#282828',
      foreground: '#ebdbb2',
      caret: '#ebdbb2',
      selection: '#504945',
      activeLine: '#3c3836',
      gutterBackground: '#282828',
      gutterForeground: '#7c6f64',
      activeGutterForeground: '#ebdbb2',
      matchingBracket: '#928374',
      searchMatch: '#b57614',
      indentGuide: '#3c3836',
      comment: '#928374',
      lineNumber: '#7c6f64',
    },
    tokens: {
      keyword: '#fb4934',
      string: '#b8bb26',
      comment: '#928374',
      number: '#d3869b',
      function: '#b8bb26',
      type: '#fabd2f',
      tag: '#8ec07c',
      property: '#8ec07c',
      operator: '#fb4934',
      constant: '#d3869b',
      variable: '#83a598',
      punctuation: '#ebdbb2',
      heading: '#b8bb26',
      emphasis: '#b8bb26',
      strong: '#fe8019',
      link: '#a89984',
      invalid: '#fb4934',
    },
  },
  {
    id: 'one-dark',
    label: 'One Dark',
    group: 'Dark',
    dark: true,
    basedOn: 'One Dark by Atom (MIT)',
    editor: {
      background: '#282c34',
      foreground: '#abb2bf',
      caret: '#528bff',
      selection: '#3d4350',
      activeLine: '#2c313a',
      gutterBackground: '#282c34',
      gutterForeground: '#4b5263',
      activeGutterForeground: '#abb2bf',
      matchingBracket: '#747369',
      searchMatch: '#3d4350',
      indentGuide: '#3b4048',
      comment: '#5c6370',
      lineNumber: '#636d83',
    },
    tokens: {
      keyword: '#c678dd',
      string: '#98c379',
      comment: '#5c6370',
      number: '#d19a66',
      function: '#61afef',
      type: '#e5c07b',
      tag: '#e06c75',
      property: '#e06c75',
      operator: '#56b6c2',
      constant: '#d19a66',
      variable: '#e06c75',
      punctuation: '#abb2bf',
      heading: '#61afef',
      emphasis: '#abb2bf',
      strong: '#e5c07b',
      link: '#56b6c2',
      invalid: '#f2777a',
    },
  },
  {
    id: 'github-dark',
    label: 'GitHub Dark',
    group: 'Dark',
    dark: true,
    basedOn: 'GitHub Dark (MIT)',
    editor: {
      background: '#0d1117',
      foreground: '#c9d1d9',
      caret: '#c9d1d9',
      selection: '#003d73',
      activeLine: '#161b22',
      gutterBackground: '#0d1117',
      gutterForeground: '#6e7781',
      activeGutterForeground: '#c9d1d9',
      matchingBracket: '#316dca',
      searchMatch: '#e3b341',
      indentGuide: '#21262d',
      comment: '#8b949e',
      lineNumber: '#6e7781',
    },
    tokens: {
      keyword: '#ff7b72',
      string: '#a5d6ff',
      comment: '#8b949e',
      number: '#79c0ff',
      function: '#d2a8ff',
      type: '#ff7b72',
      tag: '#7ee787',
      property: '#d2a8ff',
      operator: '#79c0ff',
      constant: '#ffab70',
      variable: '#79c0ff',
      punctuation: '#c9d1d9',
      heading: '#d2a8ff',
      emphasis: '#d2a8ff',
      strong: '#d2a8ff',
      link: '#a5d6ff',
      invalid: '#f97583',
    },
  },
  {
    id: 'github-light',
    label: 'GitHub Light',
    group: 'Light',
    dark: false,
    basedOn: 'GitHub Light (MIT)',
    editor: {
      background: '#ffffff',
      foreground: '#24292e',
      caret: '#044289',
      selection: '#BBDFFF',
      activeLine: '#f6f8fa',
      gutterBackground: '#ffffff',
      gutterForeground: '#6e7781',
      activeGutterForeground: '#24292e',
      matchingBracket: '#0969da',
      searchMatch: '#f9c513',
      indentGuide: '#e1e4e8',
      comment: '#6a737d',
      lineNumber: '#6e7781',
    },
    tokens: {
      keyword: '#d73a49',
      string: '#032f62',
      comment: '#6a737d',
      number: '#005cc5',
      function: '#6f42c1',
      type: '#d73a49',
      tag: '#116329',
      property: '#6f42c1',
      operator: '#005cc5',
      constant: '#e36209',
      variable: '#005cc5',
      punctuation: '#24292e',
      heading: '#005cc5',
      emphasis: '#24292e',
      strong: '#24292e',
      link: '#032f62',
      invalid: '#cb2431',
    },
  },
]

/** Look up one theme (undefined when unknown). */
export function themePackEntry(id: string): ThemePackEntry | undefined {
  return THEME_PACK.find((theme) => theme.id === id)
}

/** Themes grouped for the settings gallery. */
export function themePackGroups(): { group: string; themes: ThemePackEntry[] }[] {
  const order: ThemePackEntry['group'][] = ['Dark', 'Light', 'Contrast']
  const groups: { group: string; themes: ThemePackEntry[] }[] = []
  for (const group of order) {
    const themes = THEME_PACK.filter((theme) => theme.group === group)
    if (themes.length > 0) groups.push({ group, themes })
  }
  return groups
}
