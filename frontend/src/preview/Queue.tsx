import {
  Fragment,
  useSyncExternalStore,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import {
  useTable,
  type SortingState,
  type ColumnDef,
} from '@tanstack/react-table'
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  CircleCheck,
  CircleDashed,
  CircleX,
  Columns3,
  Droplet,
  Group,
  Inbox,
  ListFilter,
  Microscope,
  Search,
  TestTubeDiagonal,
  X,
} from 'lucide-react'
import {
  features,
  type DataTableFeatures,
} from './niko/lib/data-table-features'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Checkbox } from '../components/ui/checkbox'
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from '../components/ui/popover'
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
} from '../components/ui/table'
import {
  date,
  facets,
  labels,
  statuses,
  type RecordRow,
  type Facet,
  type Field,
} from './model'

const mobile = window.matchMedia('(max-width:730px)')
function subscribe(fn: () => void) {
  mobile.addEventListener('change', fn)
  return () => mobile.removeEventListener('change', fn)
}
const keys = Object.keys(labels) as Field[]
const columns: ColumnDef<DataTableFeatures, RecordRow>[] = keys.map((key) => ({
  accessorKey: key,
  header: labels[key],
  filterFn: 'extended',
  sortFn: key === 'received' ? 'basic' : 'alphanumeric',
}))
const icons = [Inbox, CircleDashed, CircleCheck, CircleX]
const hues = ['#b8750a', '#4e69e6', '#129369', '#d44d64']
function Spark({ rows, index }: { rows: RecordRow[]; index: number }) {
  const bins = Array.from({ length: 14 }, () => 0)
  for (const r of rows) {
    const i = 13 - Math.floor((Date.now() - r.received) / 43200000)
    if (i >= 0 && i < 14) bins[i]++
  }
  const points = bins.map((v, i) => [
    i * 8,
    36 - (32 * v) / Math.max(...bins, 1),
  ])
  const path = points
    .map(([x, y], i) =>
      i
        ? ' C' +
          (x - 4) +
          ' ' +
          points[i - 1][1] +
          ' ' +
          (x - 4) +
          ' ' +
          y +
          ' ' +
          x +
          ' ' +
          y
        : 'M0 ' + y,
    )
    .join('')
  return (
    <svg className="spark" viewBox="0 0 104 42" aria-hidden>
      <defs>
        <linearGradient id={'s' + index} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".26" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + ' V42 H0Z'} fill={'url(#s' + index + ')'} />
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}
function Menu({
  label,
  icon,
  children,
}: {
  label: string
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">
          {icon}
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="options">
        {children}
      </PopoverContent>
    </Popover>
  )
}
function value(row: RecordRow, k: Field) {
  if (k === 'received') return date(row.received)
  if (k === 'status')
    return (
      <span className={'badge st' + statuses.indexOf(row.status)}>
        {row.status}
      </span>
    )
  if (k === 'type') {
    const Icon =
      row.type === 'Tissue'
        ? Microscope
        : row.type === 'Other'
          ? TestTubeDiagonal
          : Droplet
    return (
      <span className={'specimen ' + row.type}>
        <Icon />
        {row.type}
      </span>
    )
  }
  return row[k]
}
function toggle<T>(arr: T[], item: T) {
  return arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item]
}
export function Queue({
  data,
  open,
  initial,
}: {
  data: RecordRow[]
  open: (s: RecordRow) => void
  initial: Partial<Record<Facet, string[]>>
}) {
  const [query, search] = useState('')
  const [filters, setFilters] = useState(initial)
  const [sorting, sort] = useState<SortingState>([
    { id: 'received', desc: true },
  ])
  const [group, groupBy] = useState<Facet | ''>('')
  const [hidden, hide] = useState<Field[]>(['container'])
  const [selected, select] = useState<string[]>([])
  const [page, jump] = useState(0)
  const narrow = useSyncExternalStore(subscribe, () => mobile.matches)
  const order: Field[] = narrow
    ? ['id', 'status', 'type', 'workflow', 'step', 'received', 'container']
    : keys
  const fields = order.filter((k) => !hidden.includes(k))
  const [since, from] = useState('')
  const [until, to] = useState('')
  const range = since || until
  const active = Object.entries(filters).filter(([, v]) => v.length)
  const table = useTable({
    features,
    columns,
    data: range
      ? data.filter(
          (r) =>
            (!since || r.received >= Date.parse(since + 'T00:00:00')) &&
            (!until || r.received <= Date.parse(until + 'T23:59:59.999')),
        )
      : data,
    state: {
      sorting,
      columnFilters: active.map(([id, value]) => ({ id, value })),
      globalFilter: query.trim(),
    },
    globalFilterFn: (row, id, q) =>
      String(row.getValue(id)).toLowerCase().includes(q.toLowerCase()),
    onSortingChange: (update) => {
      sort(update)
      jump(0)
    },
    manualPagination: true,
  })
  const matches = table.getSortedRowModel().rows.map((r) => r.original)
  const buckets = new Map<string, RecordRow[]>()
  for (const r of matches) {
    const key = group ? r[group] : ''
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key)!.push(r)
  }
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(matches.length / 10) - 1),
  )
  const start = currentPage * 10
  const visible = Array.from(buckets.values())
    .flat()
    .slice(start, start + 10)
  const ids = visible.map((r) => r.id)
  function change(k: Facet, values: string[]) {
    setFilters({ ...filters, [k]: values })
    jump(0)
    if (k === 'status' || k === 'step' || k === 'workflow') select([])
  }
  function clear() {
    from('')
    to('')
    setFilters({})
    search('')
    jump(0)
    select([])
  }
  return (
    <>
      <section className="metrics">
        {statuses.map((s, i) => {
          const rows = data.filter((r) => r.status === s),
            Icon = icons[i]
          return (
            <button
              key={s}
              style={{ '--hue': hues[i] } as CSSProperties}
              aria-pressed={filters.status?.includes(s) ?? false}
              onClick={() =>
                change(
                  'status',
                  filters.status?.length === 1 && filters.status[0] === s
                    ? []
                    : [s],
                )
              }
            >
              <span>
                <Icon />
                {s}
              </span>
              <strong>{rows.length}</strong>
              <Spark rows={rows} index={i} />
            </button>
          )
        })}
      </section>
      <section className="panel">
        <div className="toolbar">
          <div className="search">
            <Search />
            <Input
              aria-label="Search samples"
              placeholder="Search samples…"
              value={query}
              onChange={(e) => {
                search(e.target.value)
                jump(0)
              }}
            />
          </div>
          <Menu label="Filters" icon={<ListFilter />}>
            <div className="dates">
              <b>Received</b>
              <label>
                From
                <input
                  type="date"
                  max={until}
                  value={since}
                  onChange={(e) => {
                    from(e.target.value)
                    jump(0)
                  }}
                />
              </label>
              <label>
                To
                <input
                  type="date"
                  min={since}
                  value={until}
                  onChange={(e) => {
                    to(e.target.value)
                    jump(0)
                  }}
                />
              </label>
            </div>
            {facets.map((k) => (
              <div key={k}>
                <b>{labels[k]}</b>
                {Array.from(new Set(data.map((r) => r[k])))
                  .sort()
                  .map((v) => (
                    <label key={v}>
                      <Checkbox
                        checked={filters[k]?.includes(v) ?? false}
                        onCheckedChange={() =>
                          change(k, toggle(filters[k] ?? [], v))
                        }
                      />
                      {v}
                      <small>
                        {table.getColumn(k)?.getFacetedUniqueValues().get(v) ??
                          0}
                      </small>
                    </label>
                  ))}
              </div>
            ))}
          </Menu>
          <Menu label={group ? labels[group] : 'Group by'} icon={<Group />}>
            {(['', ...facets] as const).map((k) => (
              <button
                key={k}
                aria-pressed={group === k}
                onClick={() => {
                  groupBy(k)
                  jump(0)
                }}
              >
                {k ? labels[k] : 'No grouping'}
              </button>
            ))}
          </Menu>
          <Menu label="Columns" icon={<Columns3 />}>
            {keys.slice(1).map((k) => (
              <label key={k}>
                <Checkbox
                  checked={!hidden.includes(k)}
                  onCheckedChange={() => hide(toggle(hidden, k))}
                />
                {labels[k]}
              </label>
            ))}
          </Menu>
        </div>
        {(range || active.length > 0 || selected.length > 0) && (
          <div className="chips">
            {range && (
              <button
                onClick={() => {
                  from('')
                  to('')
                  jump(0)
                }}
              >
                Received · {since || 'Start'} – {until || 'Today'} <X />
              </button>
            )}
            {active.flatMap(([k, values]) =>
              values.map((v) => (
                <button
                  key={k + v}
                  onClick={() => change(k as Facet, toggle(values, v))}
                >
                  {labels[k as Facet]} · {v}
                  <X />
                </button>
              )),
            )}
            {selected.length > 0 && (
              <button onClick={() => select([])}>
                {selected.length} selected ·{' '}
                {selected.filter((id) => !ids.includes(id)).length} off page{' '}
                <X />
              </button>
            )}
            <button onClick={clear}>Clear all</button>
          </div>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <Checkbox
                  aria-label="Select page"
                  disabled={!ids.length}
                  checked={
                    ids.length > 0 && ids.every((id) => selected.includes(id))
                      ? true
                      : ids.some((id) => selected.includes(id))
                        ? 'indeterminate'
                        : false
                  }
                  onCheckedChange={(checked) =>
                    select(
                      checked
                        ? [...new Set([...selected, ...ids])]
                        : selected.filter((id) => !ids.includes(id)),
                    )
                  }
                />
              </TableHead>
              {fields.map((k) => {
                const col = table.getColumn(k)!,
                  dir = col.getIsSorted(),
                  Icon =
                    dir === 'asc' ? ArrowUp : dir ? ArrowDown : ChevronsUpDown
                return (
                  <TableHead
                    key={k}
                    aria-sort={
                      dir
                        ? dir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button onClick={col.getToggleSortingHandler()}>
                      {labels[k]}
                      <Icon />
                    </button>
                  </TableHead>
                )
              })}
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((r, i) => (
              <Fragment key={r.id}>
                {group && (!i || visible[i - 1][group] !== r[group]) && (
                  <TableRow>
                    <TableCell className="groupRow" colSpan={fields.length + 2}>
                      {labels[group]} · {r[group]} (
                      {buckets.get(r[group])!.length})
                    </TableCell>
                  </TableRow>
                )}
                <TableRow
                  data-state={selected.includes(r.id) ? 'selected' : ''}
                  onClick={() => open(r)}
                >
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      aria-label={'Select ' + r.id}
                      checked={selected.includes(r.id)}
                      onCheckedChange={() => select(toggle(selected, r.id))}
                    />
                  </TableCell>
                  {fields.map((k) => (
                    <TableCell key={k}>
                      {k === 'id' ? (
                        <button className="sampleId">{r.id}</button>
                      ) : (
                        value(r, k)
                      )}
                    </TableCell>
                  ))}
                  <TableCell>
                    <ChevronRight />
                  </TableCell>
                </TableRow>
              </Fragment>
            ))}
          </TableBody>
        </Table>
        {!matches.length && (
          <div className="empty">
            No matching samples{' '}
            <Button variant="link" onClick={clear}>
              Clear filters
            </Button>
          </div>
        )}
        <footer>
          <span aria-live="polite">
            {matches.length ? start + 1 : 0}–{start + visible.length} of{' '}
            {matches.length} samples
          </span>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Previous page"
            disabled={!currentPage}
            onClick={() => jump(currentPage - 1)}
          >
            <ChevronLeft />
          </Button>
          {currentPage + 1} / {Math.max(1, Math.ceil(matches.length / 10))}
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Next page"
            disabled={start + 10 >= matches.length}
            onClick={() => jump(currentPage + 1)}
          >
            <ChevronRight />
          </Button>
        </footer>
      </section>
    </>
  )
}
