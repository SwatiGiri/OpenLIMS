import { Button } from './system/ui/button'
import {
  Layers3,
  FlaskConical,
  GitBranch,
  Microscope,
  Search,
  TestTube,
  UserRound,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, errorMessage } from './api'
import type { Destination, Kind, SearchPage } from './search'

const pageSize = 20
const icons = {
  batch: Layers3,
  sample: TestTube,
  workflow: GitBranch,
  reagent: FlaskConical,
  instrument: Microscope,
  user: UserRound,
}
const labels = {
  batch: 'Batch',
  sample: 'Sample',
  workflow: 'Workflow',
  reagent: 'Reagent',
  instrument: 'Instrument',
  user: 'User',
}

type Props = {
  admin: boolean
  disabled: boolean
  onSelect: (destination: Destination) => void
}

export function GlobalSearch({ disabled, ...props }: Props) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        disabled ||
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== 'k'
      )
        return
      if (document.querySelector('dialog[open], [role=dialog]') && !open) return
      event.preventDefault()
      setOpen(true)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [disabled, open])

  return (
    <>
      <Button
        variant="outline"
        className="text-muted-foreground font-normal sm:w-52 justify-start"
        type="button"
        aria-label="Search OpenLIMS"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Search size={16} />
        <span className="max-sm:hidden text-[13px]">Search OpenLIMS</span>
        <kbd className="max-sm:hidden ml-auto text-xs">
          {navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K'}
        </kbd>
      </Button>
      {open && <SearchDialog {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

function SearchDialog({
  admin,
  onSelect,
  onClose,
}: Omit<Props, 'disabled'> & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [kind, setKind] = useState<Kind | ''>('')
  const [offset, setOffset] = useState(0)
  const [page, setPage] = useState<SearchPage | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const matches = page?.items ?? []

  function reset(nextOffset = 0) {
    setPage(null)
    setError('')
    setActive(0)
    setOffset(nextOffset)
    dialog.current?.querySelector('input')?.focus()
  }

  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useEffect(() => {
    if (!query.trim()) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(() => {
      api
        .search(query.trim(), kind, offset, pageSize, signal)
        .then((result) => {
          if (!signal.aborted) setPage(result)
        })
        .catch((reason) => {
          if (!signal.aborted) setError(errorMessage(reason))
        })
    }, 200)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, kind, offset, retry])

  useEffect(() => {
    document
      .getElementById('match-' + active)
      ?.scrollIntoView({ block: 'nearest' })
  }, [active, page])

  function choose(destination: Destination) {
    dialog.current?.close()
    onClose()
    onSelect(destination)
  }

  return (
    <dialog
      className="global-search"
      ref={dialog}
      aria-label="Search OpenLIMS"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="global-input">
        <Search size={20} />
        <input
          role="combobox"
          aria-label="Search OpenLIMS"
          placeholder="Search OpenLIMS"
          autoComplete="off"
          aria-controls="global-results"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-activedescendant={
            matches[active] ? 'match-' + active : undefined
          }
          maxLength={254}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            reset()
          }}
          onKeyDown={(event) => {
            if (!matches.length || event.nativeEvent.isComposing) return
            if (event.key === 'Enter') choose(matches[active])
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const delta = event.key === 'ArrowDown' ? 1 : -1
              setActive((active + delta + matches.length) % matches.length)
            }
          }}
        />
        <button
          type="button"
          className="icon-button"
          aria-label="Close search"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      <div className="global-message">
        <select
          aria-label="Record type"
          value={kind}
          onChange={(event) => {
            setKind(event.target.value as Kind | '')
            reset()
          }}
        >
          <option value="">All types</option>
          {Object.entries(labels).map(
            ([value, label]) =>
              (admin || value !== 'user') && (
                <option key={value} value={value}>
                  {label}
                </option>
              ),
          )}
        </select>
        <span role="status">
          {!query.trim() ? (
            'Search by ID, name, type or step.'
          ) : error ? (
            <>
              {error}{' '}
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  reset(offset)
                  setRetry((value) => value + 1)
                }}
              >
                Retry
              </button>
            </>
          ) : !page ? (
            'Searching…'
          ) : !matches.length ? (
            'No matches found.'
          ) : offset || page.has_more ? (
            'Results ' + (offset + 1) + '–' + (offset + matches.length)
          ) : (
            matches.length + (matches.length === 1 ? ' result' : ' results')
          )}
        </span>
      </div>
      <div id="global-results" role="listbox" aria-label="Search results">
        {matches.map((match, index) => {
          const Icon = icons[match.kind]
          return (
            <div
              role="option"
              id={'match-' + index}
              key={match.kind + match.id}
              aria-selected={active === index}
              onClick={() => choose(match)}
            >
              <Icon size={18} />
              <div>
                <strong>{match.title}</strong>
                <small>{match.detail}</small>
              </div>
              <small>{labels[match.kind]}</small>
            </div>
          )
        })}
      </div>
      {page && (offset > 0 || page.has_more) && (
        <div className="search-pages">
          <button
            className="button secondary"
            disabled={!offset}
            onClick={() => reset(offset - pageSize)}
          >
            Previous
          </button>
          <button
            className="button secondary"
            disabled={!page.has_more}
            onClick={() => reset(offset + pageSize)}
          >
            Next
          </button>
        </div>
      )}
    </dialog>
  )
}
