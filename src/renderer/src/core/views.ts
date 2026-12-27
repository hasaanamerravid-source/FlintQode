import type { EditorView } from '@codemirror/view'

/** Views mounted for one tab (a split view has two). */
const views = new Map<string, Set<EditorView>>()

/** The view of a tab that was focused last; commands act on this one. */
const active = new Map<string, EditorView>()

/** Views that share the same document (split view). */
const groups = new Map<string, Set<EditorView>>()

/** Keep a reference to the live CodeMirror view of a tab. */
export function registerView(id: string, view: EditorView): () => void {
  let set = views.get(id)
  if (!set) {
    set = new Set()
    views.set(id, set)
  }
  set.add(view)
  active.set(id, view)
  return () => {
    const current = views.get(id)
    if (!current) return
    current.delete(view)
    if (current.size === 0) {
      views.delete(id)
      active.delete(id)
      return
    }
    if (active.get(id) === view) {
      const next = [...current].at(-1)
      if (next) active.set(id, next)
      else active.delete(id)
    }
  }
}

/** Mark one of the mounted views as the focused pane. */
export function setActiveView(id: string, view: EditorView): void {
  if (views.get(id)?.has(view)) active.set(id, view)
}

export function getView(id: string | null | undefined): EditorView | undefined {
  if (!id) return undefined
  const current = active.get(id)
  if (current) return current
  const set = views.get(id)
  if (!set) return undefined
  for (const view of set) return view
  return undefined
}

/** Every view mounted for a tab, in creation order. */
export function getViews(id: string | null | undefined): EditorView[] {
  if (!id) return []
  const set = views.get(id)
  return set ? [...set] : []
}

export function getAllViews(): EditorView[] {
  const out: EditorView[] = []
  for (const set of views.values()) for (const view of set) out.push(view)
  return out
}

/** Join a view to a split group. */
export function joinGroup(group: string, view: EditorView): () => void {
  let set = groups.get(group)
  if (!set) {
    set = new Set()
    groups.set(group, set)
  }
  set.add(view)
  return () => {
    set?.delete(view)
    if (set && set.size === 0) groups.delete(group)
  }
}

/** Every view of a split group, including `self`. */
export function getGroupViews(group: string): EditorView[] {
  const set = groups.get(group)
  return set ? [...set] : []
}

/** All other views that belong to the same split group. */
export function peersOf(group: string, self: EditorView): EditorView[] {
  const set = groups.get(group)
  if (!set) return []
  return [...set].filter((v) => v !== self)
}
