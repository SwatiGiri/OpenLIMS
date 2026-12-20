import { usePendingWrite } from './navigationGuard'
import { useEffect, useState } from 'react'
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearch,
} from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Upload, ArrowLeft, CalendarDays } from 'lucide-react'
import {
  api,
  ApiError,
  latestWorkflows,
  errorMessage,
  type Sample,
  type SampleDetail,
  type Status,
} from './api'
import { useWorkspace, positiveId } from './workspace'
import {
  SampleList,
  SampleRecord,
  StatusBadge,
  NewSampleDialog,
  statuses,
  sampleTypes,
} from './Samples'
import { stepKey, CreateBatchDialog } from './Batches'
import { BulkDialog } from './BulkDialog'
import { ImportSamples } from './ImportSamples'
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetDescription,
  SheetHeader,
} from './system/ui/sheet'
import { Badge } from './system/ui/badge'
import { Button } from './system/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from './system/ui/popover'
import { Input } from './system/ui/input'
import { Tabs, TabsList, TabsTrigger } from './system/ui/tabs'

import { type Search } from './sampleFilters'
export function SamplePage() {
  const {
    user,
    samples,
    workflows,
    batches,
    batchError,
    batchesPending,
    reload,
    searchReset,
  } = useWorkspace()
  const { batchId, sampleId } = useParams({ strict: false })
  const selected = positiveId(sampleId)
  const filters = useSearch({ from: '/records' })
  const { status, step, workflow, from, to, period, type, ...grid } = filters
  const scope = { status, step, workflow, from, to, period, type }
  const path = useLocation({ select: (l) => l.pathname })
  const create = path === '/samples/new',
    upload = path === '/samples/import'
  const canEdit = user.role === 'lab_user'
  const batch = batches.find((b) => b.id === positiveId(batchId))
  const memberIds = new Set(batch?.sample_ids)
  const members = batchId ? samples.filter((s) => memberIds.has(s.id)) : samples
  const subset = members.filter((s) => {
    const timestamp = period === 'completed' ? s.completed_at : s.received_at
    const date = timestamp ? new Date(timestamp).toISOString().slice(0, 10) : ''
    return (
      (!workflow || s.workflow_id === workflow) &&
      (!type || s.sample_type === type) &&
      (!step || stepKey(s) === step) &&
      (!from || date >= from) &&
      (!to || (!!date && date <= to)) &&
      (!period || !!timestamp)
    )
  })
  const visible = status ? subset.filter((s) => s.status === status) : subset
  const [text, search] = useState('')
  const [building, build] = useState<Sample[]>()
  const [bulk, process] = useState<Sample[]>()
  const save = usePendingWrite()
  const [busy, pending] = useState(false)
  const [error, report] = useState('')
  const [version, reset] = useState(0)
  const client = useQueryClient()
  const navigate = useNavigate()
  const detail = useQuery({
    queryKey: ['sample', selected],
    queryFn: ({ signal }) => api.sample(selected!, signal),
    enabled: !!selected && (!batchId || memberIds.has(selected)),
    staleTime: 0,
  })
  useEffect(() => {
    report('')
  }, [path])
  useEffect(() => {
    search('')
  }, [status, batchId, step, workflow, from, to, type, period, searchReset])
  const assignable = latestWorkflows(workflows).filter((w) => w.active)
  function list(next: Search, replace = false) {
    const options = { search: next, replace, resetScroll: false }
    if (batchId)
      void navigate({
        ...options,
        to: '/batches/$batchId',
        params: { batchId },
      })
    else void navigate({ ...options, to: '/samples' })
  }
  function show(id: number, replace = false) {
    const options = {
      search: replace ? {} : filters,
      replace,
      resetScroll: false,
    }
    if (batchId)
      void navigate({
        ...options,
        to: '/batches/$batchId/samples/$sampleId',
        params: { batchId, sampleId: String(id) },
      })
    else
      void navigate({
        ...options,
        to: '/samples/$sampleId',
        params: { sampleId: String(id) },
      })
  }
  async function mutate(
    action: () => Promise<SampleDetail>,
    targetId?: number,
  ) {
    pending(true)
    report('')
    try {
      const saved = await save(action)
      client.setQueryData(['sample', saved.id], saved)
      client.setQueryData<Sample[]>(['samples'], (old) => [
        saved,
        ...(old ?? []).filter((s) => s.id !== saved.id),
      ])
      reload()
      if (!targetId) {
        search('')
        show(saved.id, true)
      }
      return true
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && targetId) reload()
      report(errorMessage(e))
      return false
    } finally {
      pending(false)
    }
  }
  if (batch && sampleId && (!selected || !memberIds.has(selected)))
    return (
      <p role="alert">
        This sample does not belong to the batch.{' '}
        <Button variant="link" onClick={() => list(filters, true)}>
          View batch
        </Button>
      </p>
    )
  if (batchId && !batch)
    return (
      <p role="status">
        {batchesPending
          ? 'Loading batch…'
          : batchError
            ? 'Cannot load batch.'
            : 'Batch not found.'}{' '}
        <Link to="/batches" className="text-primary">
          Batches
        </Link>
      </p>
    )
  const definition = workflows.find((w) => w.id === batch?.workflow_id)
  const article = detail.data
  const steps = workflows
    .flatMap((w) =>
      Object.entries(w.steps).map(([key, s]) => ({
        key: w.id + ':' + key,
        label: w.name + ' v' + w.version + ' · ' + s.label,
      })),
    )
    .filter((s) => s.key === step || members.some((r) => stepKey(r) === s.key))
  const activeScope = !!(step || from || to || workflow || type || period)
  const batchWorkflow = workflows.find(
    (w) => building?.[0]?.workflow_id === w.id,
  )
  return (
    <>
      {batch && (
        <Link
          className="text-primary inline-flex items-center gap-2"
          to="/batches"
        >
          <ArrowLeft className="size-4" />
          Batches
        </Link>
      )}
      <div className="flex flex-wrap gap-3 items-center">
        <h1 className="text-[26px] font-semibold tracking-tight break-words">
          {batch?.name ?? (canEdit ? 'Worklist' : 'Samples')}
        </h1>
        <Badge variant="secondary">{visible.length}</Badge>
        {canEdit && !batch && (
          <div className="sm:ml-auto flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link to="/samples/import" search={filters}>
                <Upload />
                Add multiple samples
              </Link>
            </Button>
            <Button asChild>
              <Link to="/samples/new" search={filters}>
                <Plus />
                New sample
              </Link>
            </Button>
          </div>
        )}
      </div>
      {batch && (
        <p className="text-muted-foreground">
          {definition?.name} · v{definition?.version} · Created at{' '}
          {definition?.steps[batch.step]?.label} by {batch.created_by} on{' '}
          {new Date(batch.created_at).toLocaleDateString()}
        </p>
      )}
      <div className="flex flex-wrap gap-2 items-center justify-between border-b">
        <div className="overflow-auto">
          <Tabs
            value={status ?? 'all'}
            onValueChange={(v) =>
              list({
                ...filters,
                page: undefined,
                status: v === 'all' ? undefined : (v as Status),
              })
            }
          >
            <TabsList variant="line">
              <TabsTrigger value="all">
                All{' '}
                <span className="text-xs text-muted-foreground">
                  {subset.length}
                </span>
              </TabsTrigger>
              {(Object.keys(statuses) as Status[]).map((k) => (
                <TabsTrigger key={k} value={k}>
                  {statuses[k]}
                  <span className="text-xs text-muted-foreground">
                    {subset.filter((r) => r.status === k).length}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        <div className="flex gap-2 items-center pb-2 flex-wrap">
          <select
            aria-label="Current workflow step"
            className="rounded-lg border px-2 h-8 text-[13px] max-w-56"
            value={step ?? ''}
            onChange={(e) =>
              list({
                ...filters,
                step: e.target.value || undefined,
                page: undefined,
              })
            }
          >
            <option value="">All steps</option>
            {steps.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm">
                <CalendarDays />
                {period === 'completed' ? 'Completed' : 'Received'}
                {from || to
                  ? ' · ' + (from ?? 'Start') + ' – ' + (to ?? 'Today')
                  : ''}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="space-y-3" align="end">
              <p className="font-medium">
                {period === 'completed' ? 'Completed' : 'Received'} date · UTC
              </p>
              <label className="block">
                From
                <Input
                  type="date"
                  max={to}
                  value={from ?? ''}
                  onChange={(e) =>
                    list(
                      {
                        ...filters,
                        from: e.target.value || undefined,
                        page: undefined,
                      },
                      true,
                    )
                  }
                />
              </label>
              <label className="block">
                Through
                <Input
                  type="date"
                  min={from}
                  value={to ?? ''}
                  onChange={(e) =>
                    list(
                      {
                        ...filters,
                        to: e.target.value || undefined,
                        page: undefined,
                      },
                      true,
                    )
                  }
                />
              </label>
              <Button
                variant="link"
                onClick={() =>
                  list({
                    ...filters,
                    from: undefined,
                    to: undefined,
                    period: undefined,
                    page: undefined,
                  })
                }
              >
                Clear dates
              </Button>
            </PopoverContent>
          </Popover>
        </div>
      </div>
      {activeScope && (
        <div className="flex gap-2 flex-wrap items-center">
          {workflow && (
            <Badge variant="outline">
              {workflows.find((w) => w.id === workflow)?.name ??
                'Workflow ' + workflow}
            </Badge>
          )}
          {type && <Badge variant="outline">{sampleTypes[type]}</Badge>}
          <Button variant="link" onClick={() => list({})}>
            Clear scope
          </Button>
        </div>
      )}
      <SampleList
        key={JSON.stringify([batchId, scope, version, searchReset])}
        samples={visible}
        workflows={workflows}
        busy={busy}
        selected={selected ?? null}
        search={text}
        onSearch={(value) => {
          search(value)
          if (grid.page) list({ ...filters, page: undefined }, true)
        }}
        onSelect={(s) => show(s.id)}
        onBatch={build}
        onBulk={canEdit ? process : undefined}
        filters={grid}
        setFilters={(next) => list({ ...scope, ...next })}
      />
      {sampleId && (
        <Sheet
          open
          onOpenChange={(v) => {
            if (!v && !busy) list(filters, true)
          }}
        >
          <SheetContent className="data-[side=right]:w-full data-[side=right]:sm:max-w-[560px] overflow-y-auto gap-4 px-5 pb-6">
            <SheetHeader className="px-0 pr-8 pt-6">
              <SheetTitle className="flex flex-wrap items-center gap-3 break-all text-xl">
                {article?.accession ?? 'Sample record'}
                {article && <StatusBadge status={article.status} />}
              </SheetTitle>
              <SheetDescription>
                {article
                  ? sampleTypes[article.sample_type] +
                    ' · ' +
                    (article.run?.workflow.name ?? 'No workflow assigned')
                  : 'Sample details'}
              </SheetDescription>
            </SheetHeader>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            {!selected ? (
              <p role="alert">Invalid sample ID.</p>
            ) : detail.error ? (
              <p role="alert">
                {errorMessage(detail.error)}{' '}
                <Button variant="link" onClick={() => detail.refetch()}>
                  Retry
                </Button>
              </p>
            ) : article ? (
              <>
                <SampleRecord
                  key={article.id + ':' + article.run?.revision}
                  sample={article}
                  workflows={assignable}
                  canProcess={canEdit}
                  mutate={mutate}
                  busy={busy}
                />
                {batches
                  .filter((b) => b.sample_ids.includes(article.id))
                  .map((b) => (
                    <Link
                      className="text-primary"
                      key={b.id}
                      to="/batches/$batchId"
                      params={{ batchId: String(b.id) }}
                    >
                      Batch · {b.name}
                    </Link>
                  ))}
              </>
            ) : (
              <p role="status">Loading sample…</p>
            )}
          </SheetContent>
        </Sheet>
      )}
      {canEdit && create && (
        <NewSampleDialog
          busy={busy}
          error={error}
          onClose={() => list(filters, true)}
          mutate={mutate}
        />
      )}
      {canEdit && upload && (
        <ImportSamples
          onSaved={reload}
          onClose={(saved, assign) => {
            list(saved.length ? {} : filters, true)
            if (saved.length) {
              search('')
              if (assign) process(saved)
            }
          }}
        />
      )}
      {!canEdit && (create || upload) && (
        <p role="alert">Only lab users can register samples.</p>
      )}
      {building && batchWorkflow && (
        <CreateBatchDialog
          samples={building}
          workflow={batchWorkflow}
          onClose={(b) => {
            build(undefined)
            if (b) {
              client.setQueryData(['batches'], [b, ...batches])
              reload()
              void navigate({
                to: '/batches/$batchId',
                params: { batchId: String(b.id) },
              })
            }
          }}
        />
      )}
      {bulk && (
        <BulkDialog
          onSaved={reload}
          samples={bulk}
          workflows={assignable}
          onClose={(done) => {
            process(undefined)
            if (done) reset((n) => n + 1)
          }}
        />
      )}
    </>
  )
}
