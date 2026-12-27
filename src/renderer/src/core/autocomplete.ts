/**
 * Buffer-word completion and the language snippet sources.
 *
 * These are registered as CodeMirror `autocomplete` language-data sources, so
 * they must be a list of sources (each one a function), not a list of results.
 */

import {
  completeAnyWord,
  snippetCompletion,
  type Completion,
  type CompletionSource,
  type CompletionResult,
} from '@codemirror/autocomplete'

/** A snippet completion that inserts a template with ${1}, ${2} tab stops. */
function snippet(label: string, template: string, detail: string): Completion {
  return snippetCompletion(template, { label, type: 'snippet', detail })
}

/** Snippet source for a given language id. Returns null when the language has none. */
function snippetSource(language: string): CompletionSource | null {
  const common = [
    snippet('for', 'for (${1:const i = 0}; ${1} < ${2:len}; ${1}++) {\n\t${3:// body}\n}', 'for loop'),
    snippet('while', 'while (${1:condition}) {\n\t${2:// body}\n}', 'while loop'),
    snippet('if', 'if (${1:condition}) {\n\t${2:// body}\n}', 'if statement'),
    snippet('ifelse', 'if (${1:condition}) {\n\t${2:// body}\n} else {\n\t${3:// body}\n}', 'if / else'),
    snippet('fn', 'function ${1:name}(${2:params}) {\n\t${3:// body}\n}', 'function'),
    snippet('try', 'try {\n\t${1:// body}\n} catch (${2:error}) {\n\t${3:// handle}\n}', 'try / catch'),
  ]
  const byLanguage: Record<string, Completion[]> = {
    javascript: [
      ...common,
      snippet('class', 'class ${1:Name} {\n\t${2:// body}\n}', 'class'),
      snippet('arrow', 'const ${1:name} = (${2:params}) => {\n\t${3:// body}\n}', 'arrow function'),
      snippet('promise', 'new Promise((resolve, reject) => {\n\t${1:// body}\n})', 'promise'),
    ],
    typescript: [
      ...common,
      snippet('interface', 'interface ${1:Name} {\n\t${2:// body}\n}', 'interface'),
      snippet('type', 'type ${1:Name} = ${2:// type}\n', 'type alias'),
      snippet('class', 'class ${1:Name} {\n\t${2:// body}\n}', 'class'),
    ],
    python: [
      ...common,
      snippet('def', 'def ${1:name}(${2:params}):\n\t${3:// body}\n', 'function'),
      snippet('class', 'class ${1:Name}:\n\t${2:// body}\n', 'class'),
      snippet('try', 'try:\n\t${1:// body}\nexcept ${2:Exception} as ${3:e}:\n\t${4:// handle}\n', 'try / except'),
    ],
    java: [
      ...common,
      snippet(
        'class',
        'public class ${1:Name} {\n\tpublic static void main(String[] args) {\n\t\t${2:// body}\n\t}\n}',
        'class',
      ),
      snippet('method', 'public ${1:void} ${2:name}(${3:params}) {\n\t${4:// body}\n}', 'method'),
      snippet('main', 'public static void main(String[] args) {\n\t${1:// body}\n}', 'main method'),
    ],
  }
  const list = byLanguage[language]
  if (!list) return null
  return (context): CompletionResult | null => {
    const word = context.matchBefore(/[A-Za-z_][\w-]*/)
    if (!word && !context.explicit) return null
    return { from: word?.from ?? context.pos, options: list, validFor: /^[A-Za-z_][\w-]*$/ }
  }
}

/**
 * The completion sources for a language: buffer-word completion always, plus
 * the snippets of the languages that ship them.
 */
export function completionSources(language: string): CompletionSource[] {
  const sources: CompletionSource[] = [completeAnyWord]
  const snippets = snippetSource(language)
  if (snippets) sources.push(snippets)
  return sources
}
