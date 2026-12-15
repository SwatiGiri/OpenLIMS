export type Kind = 'sample' | 'batch' | 'workflow' | 'reagent' | 'instrument' | 'user'
export type Destination = { kind: Kind; id: number }

export type SearchPage = {
  items: (Destination & { title: string; detail: string })[]
  has_more: boolean
}

export function searchTarget(destination: Destination) {
  function focus(node: HTMLElement | null) {
    if (!node) return
    node.focus({ preventScroll: true })
    node.scrollIntoView({ block: 'center' })
  }
  return (kind: Kind, id: number | null) => destination.kind === kind && destination.id === id
    ? { ref: focus, tabIndex: -1, 'data-search-target': true }
    : {}
}

export type SearchTarget = ReturnType<typeof searchTarget>
