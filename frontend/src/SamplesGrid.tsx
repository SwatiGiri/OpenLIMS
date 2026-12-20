import { Link, useParams, useSearch } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import {
  useTable,
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  type RowSelectionState,
} from '@tanstack/react-table'
import type { Sample, Workflow } from './api'
import { stepKey } from './Batches'
import { statuses, containers, sampleTypes, StatusBadge } from './SamplesFields'
import {
  DataGrid,
  DataGridContainer,
  dataGridFeatures,
  type DataGridFeatures,
} from './system/ui/data-grid'
import { DataGridColumnHeader } from './system/ui/data-grid-column-header'
import { DataGridPagination } from './system/ui/data-grid-pagination'
import { DataGridColumnFilter } from './system/ui/data-grid-column-filter'
import { DataGridColumnVisibility } from './system/ui/data-grid-column-visibility'
import {
  DataGridTable,
  DataGridTableRowSelect,
  DataGridTableRowSelectAll,
} from './system/ui/data-grid-table'
import { Popover as RadixPopover } from 'radix-ui'
import { Popover, PopoverContent, PopoverTrigger } from './system/ui/popover'
import { Input } from './system/ui/input'
import { Button } from './system/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './system/ui/dropdown-menu'
import { Layers, Columns3, Download, Search } from 'lucide-react'

import {
  fields,
  facets,
  sizes,
  type Field,
  type Facet,
  type GridFilters,
} from './sampleFilters'
const date = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
const received = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
function derive(s: Sample) {
  return {
    accession: s.accession,
    statuses: s.status,
    workflowIds: String(s.workflow_id ?? 0),
    step: s.current_step_label ?? '—',
    types: s.sample_type,
    containers: s.container_type,
    received: s.received_at,
    expires: s.expires_on ?? '',
  }
}
function download(rows: Sample[], label: (k: Field, v: string) => string) {
  const keys = Object.keys(fields) as Field[]
  const lines = rows.map((r) => {
    const item = derive(r)
    return keys
      .map((k) => {
        const text =
          k === 'received' || k === 'expires' ? item[k] : label(k, item[k])
        return (
          '"' +
          (/^\s*[=+@-]/.test(text) ? "'" : '') +
          text.replaceAll('"', '""') +
          '"'
        )
      })
      .join(',')
  })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([[Object.values(fields).join(','), ...lines].join('\r\n')], {
      type: 'text/csv',
    }),
  )
  a.download = 'openlims-samples.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
interface Props {
  samples: Sample[]
  workflows: Workflow[]
  selected: number | null
  busy: boolean
  search: string
  onSearch: (value: string) => void
  onSelect: (sample: Sample) => void
  onBatch: (samples: Sample[]) => void
  onBulk?: (samples: Sample[]) => void
  filters: GridFilters
  setFilters: (filters: GridFilters) => void
}

export function SampleList({
  samples,
  workflows,
  selected,
  busy,
  search,
  onSearch,
  onSelect,
  onBatch,
  onBulk,
  filters,
  setFilters,
}: Props) {
  const { batchId } = useParams({ strict: false })
  const routeSearch = useSearch({ from: '/records' })
  const [rowSelection, check] = useState<RowSelectionState>({})
  const [selectMode, select] = useState(false)
  const label = useMemo(() => {
    const names: Record<string, string> = { '0': 'Unassigned' }
    for (const w of workflows) names[w.id] = w.name + ' · v' + w.version
    const labels: Partial<Record<Field, Record<string, string>>> = {
      workflowIds: names,
      types: sampleTypes,
      containers,
      statuses,
    }
    return (key: Field, value: string) => labels[key]?.[value] ?? value
  }, [workflows])
  const data = useMemo(() => {
    const query = search.trim().toLowerCase()
    return !query
      ? samples
      : samples.filter((s) => {
          const item = derive(s)
          const text = (Object.keys(fields) as Field[])
            .map((k) => label(k, item[k]))
            .join(' ')
            .toLowerCase()
          return query.split(/\s+/).every((t) => text.includes(t))
        })
  }, [samples, search, label])
  const columns = useMemo<ColumnDef<DataGridFeatures, Sample>[]>(() => {
    const cols: ColumnDef<DataGridFeatures, Sample>[] = (
      Object.keys(fields) as Field[]
    ).map((k) => ({
      id: k,
      accessorFn: (r) => derive(r)[k],
      meta: { headerTitle: fields[k] },
      header: ({ column }) => <DataGridColumnHeader column={column} />,
      size: {
        accession: 164,
        statuses: 130,
        workflowIds: 183,
        step: 145,
        types: 100,
        containers: 130,
        received: 200,
        expires: 136,
      }[k],
      enableHiding: k !== 'accession',
      filterFn: (row, id, v: string[]) => v.includes(row.getValue(id)),
      sortFn: (a, b, id) =>
        label(k, a.getValue(id)).localeCompare(
          label(k, b.getValue(id)),
          undefined,
          { numeric: true },
        ),
      cell: ({ row: { original: r } }) => {
        const value = derive(r)[k]
        if (k === 'statuses') return <StatusBadge status={r.status} />
        if (k === 'accession')
          return (
            <Link
              {...(batchId
                ? {
                    to: '/batches/$batchId/samples/$sampleId' as const,
                    params: { batchId, sampleId: String(r.id) },
                  }
                : {
                    to: '/samples/$sampleId' as const,
                    params: { sampleId: String(r.id) },
                  })}
              search={routeSearch}
              resetScroll={false}
              disabled={busy}
              className="block max-w-full whitespace-normal [overflow-wrap:anywhere] font-medium text-primary hover:underline"
              aria-current={selected === r.id}
              onClick={(e) => e.stopPropagation()}
            >
              {value}
            </Link>
          )
        const display =
          k === 'received'
            ? received.format(new Date(value))
            : k === 'expires'
              ? value
                ? date.format(new Date(value + 'T00:00:00'))
                : '—'
              : label(k, value)
        return (
          <span className="block truncate" title={display}>
            {display}
          </span>
        )
      },
    }))
    return [
      {
        id: 'selection',
        header: () => <DataGridTableRowSelectAll />,
        cell: ({ row }) => <DataGridTableRowSelect row={row} />,
        enableSorting: false,
        enableHiding: false,
        size: 46,
      },
      ...cols,
    ]
  }, [label, busy, selected, batchId, routeSearch])
  const chosen = samples.filter((r) => rowSelection[r.id])
  const selecting = selectMode || chosen.length > 0
  const batchHint = chosen.some((s) => !s.workflow_id)
    ? 'Assign a workflow before creating a batch.'
    : chosen.length < 2
      ? 'Select at least two samples to create a batch.'
      : chosen.some((s) => stepKey(s) !== stepKey(chosen[0]))
        ? 'A batch requires the same workflow version and step.'
        : ''
  const sorting: SortingState = filters.sort
    ? [{ id: filters.sort, desc: !!filters.desc }]
    : []
  const columnFilters: ColumnFiltersState = facets.flatMap((id) =>
    filters[id]?.length ? [{ id, value: filters[id] }] : [],
  )
  const group = filters.group as Facet | undefined
  const pageSize = filters.size ?? 10
  const pagination = { pageIndex: (filters.page ?? 1) - 1, pageSize }
  const table = useTable({
    features: dataGridFeatures,
    columns,
    data,
    getRowId: (r) => String(r.id),
    enableMultiSort: false,
    autoResetPageIndex: false,
    initialState: { columnVisibility: { expires: false } },
    state: { rowSelection, sorting, columnFilters, pagination },
    onRowSelectionChange: check,
    onSortingChange: (update) => {
      const [s] = typeof update === 'function' ? update(sorting) : update
      setFilters({
        ...filters,
        sort: s?.id,
        desc: s?.desc || undefined,
        page: undefined,
      })
    },
    onPaginationChange: (update) => {
      const next = typeof update === 'function' ? update(pagination) : update
      setFilters({
        ...filters,
        size: next.pageSize === 10 ? undefined : next.pageSize,
        page:
          next.pageIndex && next.pageSize === pageSize
            ? next.pageIndex + 1
            : undefined,
      })
    },
    onColumnFiltersChange: (update) => {
      const next = typeof update === 'function' ? update(columnFilters) : update
      const result: GridFilters = { ...filters, page: undefined }
      for (const key of facets)
        result[key] = next.find((v) => v.id === key)?.value as
          string[] | undefined
      setFilters(result)
    },
  })
  const rows = table.getFilteredRowModel().rows
  const offPage =
    chosen.length -
    (group
      ? 0
      : table.getRowModel().rows.filter((r) => rowSelection[r.id]).length)
  const counts = new Map<string, number>()
  if (group)
    for (const row of rows) {
      const name = row.getValue<string>(group)
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
  return (
    <DataGrid
      table={table}
      recordCount={rows.length}
      tableLayout={{ headerBackground: true, columnsVisibility: true }}
      onRowClick={(r) => {
        if (!busy) {
          if (selecting) table.getRow(String(r.id)).toggleSelected()
          else onSelect(r)
        }
      }}
    >
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative max-sm:w-full">
            <Search className="absolute top-2 left-2.5 size-4 text-muted-foreground" />
            <Input
              type="search"
              className="sm:w-52 pl-8"
              placeholder="Filter samples…"
              aria-label="Search samples"
              value={search}
              onChange={(e) => onSearch(e.target.value)}
            />
          </div>
          {facets.map((k) => (
            <DataGridColumnFilter
              key={k}
              column={table.getColumn(k)}
              title={fields[k]}
              options={Array.from(
                new Set(
                  samples.map((s) => derive(s)[k]).concat(filters[k] ?? []),
                ),
              )
                .map((v) => ({ value: v, label: label(k, v) }))
                .sort((a, b) => a.label.localeCompare(b.label))}
            />
          ))}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline">
                <Layers />
                {group ? 'By ' + fields[group] : 'Group by'}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem
                onSelect={() => setFilters({ ...filters, group: undefined })}
              >
                Show records
              </DropdownMenuItem>
              {facets.map((k) => (
                <DropdownMenuItem
                  key={k}
                  onSelect={() =>
                    setFilters({ ...filters, group: k, page: undefined })
                  }
                >
                  {fields[k]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {(search || columnFilters.length > 0 || filters.sort || group) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onSearch('')
                setFilters({})
              }}
            >
              Reset
            </Button>
          )}
          <div className="flex ml-auto gap-2">
            <DataGridColumnVisibility
              table={table}
              trigger={
                <Button variant="outline" size="sm">
                  <Columns3 />
                  Columns
                </Button>
              }
            />
            <Button
              variant="outline"
              size="sm"
              disabled={!rows.length}
              onClick={() =>
                download(
                  table.getSortedRowModel().rows.map((r) => r.original),
                  label,
                )
              }
            >
              <Download />
              Export
            </Button>
            {!selecting && !group && (
              <Button variant="outline" size="sm" onClick={() => select(true)}>
                Select samples
              </Button>
            )}
          </div>
        </div>
        {selecting && (
          <div className="bg-muted rounded-lg p-3 flex flex-wrap gap-2 items-center">
            <strong aria-live="polite" className="mr-auto">
              {chosen.length} selected
              {offPage > 0 ? ' · ' + offPage + ' off page' : ''}
            </strong>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                select(false)
                check({})
              }}
            >
              Cancel selection
            </Button>
            {chosen.length > 0 && (
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm">
                    Review selection
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  className="max-h-72 overflow-auto p-2"
                >
                  <p className="text-xs px-2 py-1 text-muted-foreground">
                    Open a sample or remove it from the selection.
                  </p>
                  {chosen.map((s) => (
                    <div
                      key={s.id}
                      className="flex justify-between gap-2 items-center"
                    >
                      <RadixPopover.Close asChild>
                        <Button
                          variant="link"
                          className="truncate block"
                          onClick={() => onSelect(s)}
                          disabled={busy}
                        >
                          {s.accession}
                        </Button>
                      </RadixPopover.Close>
                      <Button
                        variant="ghost"
                        aria-label={'Remove ' + s.accession}
                        size="sm"
                        onClick={() =>
                          check((previous) => {
                            const next = { ...previous }
                            delete next[s.id]
                            return next
                          })
                        }
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                </PopoverContent>
              </Popover>
            )}
            {onBulk && (
              <>
                <Button
                  variant="outline"
                  disabled={busy || !!batchHint}
                  onClick={() => onBatch(chosen)}
                >
                  Create batch
                </Button>
                <Button
                  disabled={busy || !chosen.length}
                  onClick={() => onBulk(chosen)}
                >
                  Bulk actions
                </Button>
                {batchHint && (
                  <p className="w-full text-muted-foreground text-xs">
                    {batchHint}
                  </p>
                )}
              </>
            )}
          </div>
        )}
        {group ? (
          <div className="divide-y border rounded-lg">
            {Array.from(counts)
              .sort((a, b) => b[1] - a[1])
              .map(([v, n]) => (
                <Button
                  key={v}
                  variant="ghost"
                  className="w-full h-12 justify-between"
                  onClick={() =>
                    setFilters({
                      ...filters,
                      [group]: [v],
                      group: undefined,
                      page: undefined,
                    })
                  }
                >
                  {label(group, v)}
                  <span>{n} samples</span>
                </Button>
              ))}
            {!counts.size && <p className="p-4">No matching samples</p>}
          </div>
        ) : pagination.pageIndex > 0 &&
          pagination.pageIndex * pageSize >= rows.length ? (
          <Button
            variant="link"
            onClick={() => setFilters({ ...filters, page: undefined })}
          >
            Page unavailable. Return to first page
          </Button>
        ) : (
          <>
            <DataGridContainer>
              <div className="overflow-auto">
                <DataGridTable />
              </div>
            </DataGridContainer>
            <div className="overflow-auto">
              <DataGridPagination sizes={sizes} />
            </div>
          </>
        )}
      </div>
    </DataGrid>
  )
}
