import { useMemo, useState } from 'react'
import {
  useTable,
  type ColumnDef,
  type SortingState,
  type ColumnFiltersState,
} from '@tanstack/react-table'
import {
  DataGrid,
  DataGridContainer,
  dataGridFeatures,
  type DataGridFeatures,
} from './ui/data-grid'
import { DataGridColumnHeader } from './ui/data-grid-column-header'
import { DataGridPagination } from './ui/data-grid-pagination'
import { DataGridColumnFilter } from './ui/data-grid-column-filter'
import { DataGridColumnVisibility } from './ui/data-grid-column-visibility'
import { DataGridTable } from './ui/data-grid-table'
import { Input } from './ui/input'
import { Button } from './ui/button'
import { Badge } from './ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { CalendarDays, Layers, Columns3, Download, Search } from 'lucide-react'
import { exportRows, late, stamp, type Sample, type Stage } from './model'

const tones = {
  'On hold': 'warning-light',
  Processing: 'info-light',
  Received: 'secondary',
  Released: 'success-light',
  Review: 'primary-outline',
} as const
export function Status({ stage }: { stage: Stage }) {
  return (
    <Badge variant={tones[stage]} size="lg">
      {stage}
    </Badge>
  )
}
const fields = {
  id: 'Sample ID',
  stage: 'Status',
  assay: 'Workflow',
  type: 'Type',
  owner: 'Assigned to',
  due: 'Due',
  received: 'Received',
  lab: 'Lab',
  batch: 'Batch',
  instrument: 'Instrument',
  lot: 'Reagent lot',
  released: 'Released',
}
type Key = keyof typeof fields
const columns: ColumnDef<DataGridFeatures, Sample>[] = (
  Object.keys(fields) as Key[]
).map((k) => ({
  accessorKey: k,
  meta: { headerTitle: fields[k] },
  header: ({ column }) => <DataGridColumnHeader column={column} />,
  size: {
    id: 120,
    stage: 126,
    assay: 170,
    type: 105,
    owner: 139,
    due: 147,
    received: 147,
    lab: 128,
    batch: 145,
    instrument: 213,
    lot: 143,
    released: 147,
  }[k],
  enableHiding: k !== 'id',
  filterFn: (row, id, values: string[]) =>
    !values.length || values.includes(row.getValue(id)),
  cell: ({ row: { original: r } }) => {
    const value = r[k]
    if (k === 'stage') return <Status stage={r.stage} />
    if (k === 'id')
      return (
        <button className="font-medium text-primary hover:underline">
          {value}
        </button>
      )

    if (typeof value === 'number')
      return (
        <span
          className={
            late(r) && k === 'due' ? 'text-red-700' : 'text-muted-foreground'
          }
        >
          {stamp(value)}
        </span>
      )
    return value || '—'
  },
}))
const actions: ColumnDef<DataGridFeatures, Sample> = {
  id: 'action',
  header: 'Next action',
  size: 190,
  cell: ({ row: { original: r } }) => (
    <span className="text-muted-foreground">
      {r.issue ||
        {
          Received: 'Start processing',
          Processing: 'Enter result',
          Review: 'Review result',
          Released: 'Closed',
          'On hold': 'Resolve hold',
        }[r.stage]}
    </span>
  ),
}
const workColumns = [...columns.slice(0, 3), actions, ...columns.slice(3)]
export function Register({
  rows,
  open,
  admin,
  work,
}: {
  rows: Sample[]
  open: (r: Sample) => void
  admin: boolean
  work: boolean
}) {
  const [pagination, page] = useState({ pageIndex: 0, pageSize: 10 })
  const [sorting, sort] = useState<SortingState>([])
  const [columnFilters, filters] = useState<ColumnFiltersState>([])
  const [query, set] = useState('')
  const [range, dates] = useState({ from: '', to: '' })
  const [group, groupBy] = useState<'stage' | 'assay' | 'owner' | 'lab' | ''>(
    '',
  )
  const data = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/)
    const from = range.from ? Date.parse(range.from + 'T00:00:00') : -Infinity
    const to = range.to ? Date.parse(range.to + 'T23:59:59.999') : Infinity
    const period =
      range.from || range.to
        ? rows.filter((r) => r.received >= from && r.received <= to)
        : rows
    return !query
      ? period
      : period.filter((r) =>
          terms.every((t) =>
            [
              r.id,
              r.type,
              r.batch,
              r.owner,
              r.assay,
              r.lot,
              r.instrument,
              r.stage,
              r.lab,
            ]
              .join(' ')
              .toLowerCase()
              .includes(t),
          ),
        )
  }, [query, rows, range])
  const table = useTable({
    features: dataGridFeatures,
    columns: work ? workColumns : columns,
    data,
    getRowId: (r) => r.id,
    initialState: {
      columnVisibility: {
        lab: admin,
        received: !work,
        batch: false,
        instrument: false,
        lot: false,
        released: false,
      },
    },
    state: { pagination, sorting, columnFilters },
    onPaginationChange: page,
    onSortingChange: sort,
    onColumnFiltersChange: (update) => {
      filters(update)
      page((p) => ({ ...p, pageIndex: 0 }))
    },
  })
  const filtered = table.getFilteredRowModel().rows
  const counts = new Map<string, number>()
  if (group)
    for (const row of filtered) {
      const key = row.original[group]
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  return (
    <DataGrid
      table={table}
      recordCount={filtered.length}
      onRowClick={open}
      tableLayout={{ headerBackground: true, columnsVisibility: true }}
    >
      <div className="space-y-4 min-w-0">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative max-sm:w-full">
            <Search className="absolute left-2.5 top-2 size-4 text-muted-foreground" />
            <Input
              placeholder="Filter samples…"
              value={query}
              aria-label="Filter samples"
              onChange={(e) => {
                set(e.target.value)
                page({ ...pagination, pageIndex: 0 })
              }}
              className="pl-8 sm:w-56"
            />
          </div>
          {(['stage', 'assay', 'owner'] as const).map((k) => (
            <DataGridColumnFilter
              key={k}
              title={fields[k]}
              column={table.getColumn(k)}
              options={Array.from(new Set(rows.map((r) => r[k])))
                .sort()
                .map((v) => ({ label: v, value: v }))}
            />
          ))}
          <Popover>
            <PopoverTrigger asChild>
              <Button size="sm" variant="outline">
                <CalendarDays />
                {range.from || range.to
                  ? (range.from || 'Start') + ' – ' + (range.to || 'Today')
                  : 'Received'}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="space-y-3">
              <p className="text-sm font-medium">Received date</p>
              {(['from', 'to'] as const).map((k) => (
                <label key={k} className="block text-sm">
                  {k === 'from' ? 'From' : 'Through'}
                  <Input
                    type="date"
                    value={range[k]}
                    min={k === 'to' ? range.from : undefined}
                    max={k === 'from' ? range.to : undefined}
                    onChange={(e) => {
                      dates({ ...range, [k]: e.target.value })
                      page({ ...pagination, pageIndex: 0 })
                    }}
                  />
                </label>
              ))}
              <Button
                variant="ghost"
                onClick={() => dates({ from: '', to: '' })}
              >
                Clear dates
              </Button>
            </PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline">
                <Layers />
                {group ? 'By ' + fields[group] : 'Group by'}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => groupBy('')}>
                Show records
              </DropdownMenuItem>
              {(['stage', 'assay', 'owner', 'lab'] as const)
                .filter((k) => admin || k !== 'lab')
                .map((k) => (
                  <DropdownMenuItem key={k} onSelect={() => groupBy(k)}>
                    {fields[k]}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {(query || range.from || range.to || columnFilters.length > 0) && (
            <Button
              variant="ghost"
              onClick={() => {
                set('')
                dates({ from: '', to: '' })
                groupBy('')
                table.resetColumnFilters()
                page({ ...pagination, pageIndex: 0 })
              }}
            >
              Reset
            </Button>
          )}
          <div className="ml-auto flex gap-2">
            <DataGridColumnVisibility
              table={table}
              trigger={
                <Button variant="outline">
                  <Columns3 />
                  Columns
                </Button>
              }
            />
            <Button
              variant="outline"
              onClick={() =>
                exportRows(
                  table.getSortedRowModel().rows.map((r) => r.original),
                )
              }
            >
              <Download />
              Export
            </Button>
          </div>
        </div>
        {group ? (
          <div className="divide-y rounded-lg border">
            {Array.from(counts)
              .sort((a, b) => b[1] - a[1])
              .map(([name, count]) => (
                <Button
                  variant="ghost"
                  key={name}
                  className="w-full justify-between rounded-none h-12 px-4"
                  onClick={() => {
                    table.getColumn(group)?.setFilterValue([name])
                    groupBy('')
                  }}
                >
                  {name}
                  <span className="text-muted-foreground tabular-nums">
                    {count} samples
                  </span>
                </Button>
              ))}
            {!counts.size && <p className="p-4">No matching samples</p>}
          </div>
        ) : (
          <>
            <DataGridContainer>
              <div className="overflow-auto">
                <DataGridTable />
              </div>
            </DataGridContainer>
            <div className="overflow-auto">
              <DataGridPagination />
            </div>
          </>
        )}
      </div>
    </DataGrid>
  )
}
