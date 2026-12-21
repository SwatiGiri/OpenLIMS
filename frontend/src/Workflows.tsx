import {
  ArrowLeft,
  GitBranch,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api, errorMessage, latestWorkflows } from './api'
import type { StepRequirements, Workflow } from './api'
import { WorkflowAuthoring, useWorkflowDraftGuard } from './WorkflowAuthoring'
import { WorkflowDiagram } from './WorkflowDiagram'
import { Button } from './system/ui/button'
import { Badge } from './system/ui/badge'
import { Input } from './system/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './system/ui/select'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from './system/ui/dialog'

type Mode = 'catalog' | 'diagram' | 'new' | 'edit' | 'requirements'
type CatalogProps = {
  workflows: Workflow[]
  canEdit: boolean
  mode: Mode
  workflowId?: number
  navigate: (mode: Mode, id?: number) => void
  onRefresh: () => void
}

export function WorkflowCatalog({
  workflows,
  canEdit,
  mode,
  workflowId,
  navigate,
  onRefresh,
}: CatalogProps) {
  const cache = useQueryClient()
  const [filter, setFilter] = useState('')
  const latest = latestWorkflows(workflows)
  const current = workflows.find((w) => w.id === workflowId)
  const versions = workflows
    .filter((w) => w.code === current?.code)
    .sort((a, b) => b.version - a.version)
  const editable = canEdit && current && current.id === versions[0]?.id
  const back = (
    <Button variant="link" className="px-0" asChild>
      <Link to="/workflows">
        <ArrowLeft />
        Workflows
      </Link>
    </Button>
  )
  function published(w: Workflow) {
    // The diagram URL can resolve before the catalog refetch completes.
    cache.setQueryData<Workflow[]>(['workflows'], (rows) =>
      rows
        ? [w, ...rows.filter((row) => row.id !== w.id)].sort(
            (a, b) => a.name.localeCompare(b.name) || b.version - a.version,
          )
        : rows,
    )
    onRefresh()
    navigate('diagram', w.id)
  }
  if (mode === 'catalog') {
    const found = latest.filter((w) =>
      [w.name, w.code, w.description].some((s) =>
        s.toLowerCase().includes(filter.trim().toLowerCase()),
      ),
    )
    return (
      <>
        <div className="flex gap-3 items-center flex-wrap">
          <h1 className="text-[26px] font-semibold tracking-tight">
            Workflows
          </h1>
          <Badge variant="secondary">{latest.length}</Badge>
          {canEdit && (
            <Button className="ml-auto" asChild>
              <Link to="/workflows/new">
                <Plus />
                New workflow
              </Link>
            </Button>
          )}
        </div>
        <div className="relative max-w-sm">
          <Search className="absolute size-4 top-2 left-2.5 text-muted-foreground" />
          <Input
            aria-label="Filter workflows"
            placeholder="Search workflows…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="pl-8"
          />
        </div>
        <div className="divide-y rounded-xl border">
          {found.map((w) => (
            <section
              className="p-5 flex items-center flex-wrap gap-4"
              key={w.id}
            >
              <div className="flex-1 min-w-[min(100%,280px)] [overflow-wrap:anywhere]">
                <div className="flex items-center flex-wrap gap-2">
                  <Link
                    className="font-semibold text-left text-base hover:text-primary"
                    to="/workflows/$id"
                    params={{ id: String(w.id) }}
                  >
                    {w.name}
                  </Link>
                  <Badge variant={w.active ? 'success-light' : 'secondary'}>
                    {w.active ? 'Active' : 'Inactive'}
                  </Badge>
                </div>
                <p className="mt-1 text-muted-foreground">{w.description}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  Version {w.version} · {Object.keys(w.steps).length} steps ·
                  Starts at {w.steps[w.initial_step].label}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" asChild>
                  <Link to="/workflows/$id" params={{ id: String(w.id) }}>
                    <GitBranch />
                    View diagram
                  </Link>
                </Button>
                {canEdit && (
                  <Button variant="outline" asChild>
                    <Link
                      to="/workflows/$id/edit"
                      params={{ id: String(w.id) }}
                    >
                      <Pencil />
                      Edit workflow
                    </Link>
                  </Button>
                )}
              </div>
            </section>
          ))}
          {!found.length && (
            <p className="text-muted-foreground p-6">
              {filter
                ? 'No matching workflows.'
                : 'No workflows published yet.'}
            </p>
          )}
        </div>
      </>
    )
  }
  if (mode !== 'diagram' && !canEdit)
    return (
      <>
        {back}
        <p role="alert">Only administrators can configure workflows.</p>
      </>
    )
  if (mode === 'new')
    return (
      <WorkflowAuthoring
        key="new"
        onClose={() => navigate('catalog')}
        onPublished={published}
      />
    )
  if (!current)
    return (
      <>
        {back}
        <p role="alert">This workflow version is unavailable.</p>
        <Button variant="outline" onClick={onRefresh}>
          Reload workflows
        </Button>
      </>
    )
  // Keep both editors mounted if a newer version arrives during a refresh.
  if (mode === 'edit')
    return (
      <WorkflowAuthoring
        key={current.id}
        workflow={current}
        superseded={!editable}
        onPublished={published}
        onClose={(refresh) => {
          if (refresh) onRefresh()
          navigate('diagram', current.id)
        }}
      />
    )
  if (mode === 'requirements')
    return (
      <Requirements
        key={current.id}
        workflow={current}
        onPublished={published}
        onClose={() => navigate('diagram', current.id)}
        latest={versions[0]}
        onRefresh={onRefresh}
      />
    )
  const steps = Object.entries(current.steps).sort(
    ([a], [b]) =>
      Number(b === current.initial_step) - Number(a === current.initial_step),
  )
  return (
    <>
      {back}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[26px] font-semibold tracking-tight break-all">
          {current.name}
        </h1>
        <Select
          value={String(current.id)}
          onValueChange={(v) => navigate('diagram', Number(v))}
        >
          <SelectTrigger aria-label="Workflow version">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {versions.map((w, i) => (
              <SelectItem key={w.id} value={String(w.id)}>
                Version {w.version}
                {!i ? ' (latest)' : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Badge variant={current.active ? 'success-light' : 'secondary'}>
          {current.active ? 'Active' : 'Inactive'}
        </Badge>
      </div>
      <p className="text-muted-foreground break-words">{current.description}</p>
      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/workflows/$id/edit" params={{ id: String(current.id) }}>
              <Pencil />
              Edit workflow
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link
              to="/workflows/$id/requirements"
              params={{ id: String(current.id) }}
            >
              <SlidersHorizontal />
              Edit requirements
            </Link>
          </Button>
          <Availability
            key={current.id}
            workflow={current}
            refresh={onRefresh}
          />
        </div>
      )}
      <section className="border overflow-hidden rounded-xl">
        <h2 className="px-5 py-3 border-b font-medium">Workflow diagram</h2>
        <WorkflowDiagram definition={current} />
      </section>
      <section className="rounded-xl border divide-y">
        <h2 className="px-5 py-3 font-medium">
          Steps and inventory requirements
        </h2>
        {steps.map(([id, s]) => (
          <div
            key={id}
            className="grid gap-2 px-5 py-4 sm:grid-cols-3 break-words"
          >
            <span className="font-medium">
              {s.label}
              {id === current.initial_step && (
                <Badge className="ml-2" variant="info-light">
                  Start
                </Badge>
              )}
            </span>
            <span>
              {s.next.length
                ? 'Next → ' +
                  s.next.map((k) => current.steps[k].label).join(' or ')
                : s.status === 'failed'
                  ? 'Failed'
                  : 'Completed'}
            </span>
            <div className="text-muted-foreground">
              {s.reagent_type && <p>Reagent · {s.reagent_type}</p>}
              {s.instrument_type && <p>Instrument · {s.instrument_type}</p>}
              {s.protocol && <p>Protocol · {s.protocol}</p>}
              {!s.instrument_type && !s.reagent_type && 'None'}
            </div>
          </div>
        ))}
      </section>
    </>
  )
}

function Availability({
  workflow,
  refresh,
}: {
  workflow: Workflow
  refresh: () => void
}) {
  const [open, setOpen] = useState(false)
  const [saving, pending] = useState(false)
  const [error, report] = useState('')
  const label = workflow.active ? 'Deactivate' : 'Reactivate'
  async function change() {
    pending(true)
    try {
      await api.setWorkflowAvailability(workflow.id, !workflow.active)
      setOpen(false)
      refresh()
    } catch (e) {
      report(errorMessage(e))
    } finally {
      pending(false)
    }
  }
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          report('')
          setOpen(true)
        }}
      >
        {label}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!saving) setOpen(v)
        }}
      >
        <DialogContent>
          <DialogTitle>
            {label} {workflow.name}?
          </DialogTitle>
          <DialogDescription>
            {workflow.active
              ? 'This stops new assignments across all versions. Existing runs can continue.'
              : 'The latest version becomes available for new assignments.'}
          </DialogDescription>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={saving}>
                Cancel
              </Button>
            </DialogClose>
            <Button disabled={saving} onClick={change}>
              {saving ? 'Saving…' : label}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function Requirements({
  latest,
  workflow,
  onClose,
  onPublished,
  onRefresh,
}: {
  latest: Workflow
  workflow: Workflow
  onClose: () => void
  onPublished: (workflow: Workflow) => void
  onRefresh: () => void
}) {
  const [saving, pending] = useState(false)
  const [error, report] = useState<unknown>()
  const [dirty, setDirty] = useState(false)
  const published = useWorkflowDraftGuard(
    dirty,
    saving,
    'Discard your changes to step requirements?',
  )
  const superseded = latest.id !== workflow.id
  const stale =
    superseded || (error instanceof ApiError && error.status === 409)
  const editable = Object.entries(workflow.steps)
    .filter(([, s]) => s.status === 'in-progress' && s.next.length)
    .sort(
      ([a], [b]) =>
        Number(b === workflow.initial_step) -
        Number(a === workflow.initial_step),
    )
  const reagents = useQuery({
    queryKey: ['workflow-reagent-types'],
    queryFn: ({ signal }) => api.reagents(signal),
    select: (lots) =>
      Array.from(new Set(lots.map((l) => l.reagent_type))).sort(),
  })
  const instruments = useQuery({
    queryKey: ['workflow-instrument-types'],
    queryFn: ({ signal }) => api.instruments(signal),
    select: (items) =>
      Array.from(new Set(items.map((i) => i.instrument_type))).sort(),
  })
  async function submit(data: FormData) {
    if (saving || stale) return
    const type = (name: string) => String(data.get(name) ?? '').trim() || null
    const steps: Record<string, StepRequirements> = Object.fromEntries(
      editable.map(([id]) => [
        id,
        {
          protocol: type(id + '-protocol'),
          success_step: type(id + '-success'),
          exception_step: type(id + '-exception'),
          reagent_type: type(id + '-reagent'),
          instrument_type: type(id + '-instrument'),
        },
      ]),
    )
    report(undefined)
    pending(true)
    try {
      const saved = await api.publishRequirements(workflow.id, steps)
      published.current = true
      onPublished(saved)
    } catch (e) {
      report(e)
    } finally {
      pending(false)
    }
  }
  return (
    <>
      <Button
        variant="link"
        className="px-0"
        onClick={onClose}
        disabled={saving}
      >
        <ArrowLeft />
        {workflow.name}
      </Button>
      <h1 className="text-[26px] font-semibold tracking-tight">
        Edit step requirements
      </h1>
      <p className="text-muted-foreground">
        Choose an inventory type or enter a new one. Leave unused fields blank.
        Existing runs keep their original requirements.
      </p>
      {superseded && !published.current && (
        <div role="alert" className="text-destructive">
          Version {workflow.version} has been superseded.{' '}
          {dirty && 'Copy your changes before leaving. '}
          <Button asChild variant="link">
            <Link
              to="/workflows/$id/requirements"
              params={{ id: String(latest.id) }}
            >
              Edit version {latest.version}
            </Link>
          </Button>
        </div>
      )}
      {(reagents.isError || instruments.isError) && (
        <p role="status">
          Some inventory suggestions are unavailable. You can still enter types
          manually.
        </p>
      )}
      <form
        className="space-y-4 max-w-3xl"
        onChange={(event) => {
          const inputs = event.currentTarget.querySelectorAll('input,select')
          setDirty(
            Array.from(inputs).some((input) =>
              input instanceof HTMLSelectElement
                ? input.value !== input.dataset.initial
                : input instanceof HTMLInputElement &&
                  input.value !== input.defaultValue,
            ),
          )
        }}
        onSubmit={(event) => {
          event.preventDefault()
          void submit(new FormData(event.currentTarget))
        }}
      >
        <datalist id="workflow-reagent-types">
          {reagents.data?.map((type) => (
            <option key={type} value={type} />
          ))}
        </datalist>
        <datalist id="workflow-instrument-types">
          {instruments.data?.map((type) => (
            <option key={type} value={type} />
          ))}
        </datalist>
        {editable.map(([id, s]) => (
          <fieldset
            key={id}
            className="rounded-lg border p-4 grid gap-4 sm:grid-cols-2"
            disabled={saving}
          >
            <legend className="font-medium px-1">{s.label}</legend>
            <label>
              Reagent type
              <Input
                className="mt-1"
                name={id + '-reagent'}
                list="workflow-reagent-types"
                readOnly={stale}
                maxLength={100}
                defaultValue={s.reagent_type ?? ''}
              />
            </label>
            <label>
              Instrument type
              <Input
                className="mt-1"
                name={id + '-instrument'}
                list="workflow-instrument-types"
                readOnly={stale}
                maxLength={100}
                defaultValue={s.instrument_type ?? ''}
              />
            </label>
            <label className="sm:col-span-2">
              Instrument protocol and version (optional)
              <Input
                className="mt-1"
                name={id + '-protocol'}
                readOnly={stale}
                maxLength={100}
                defaultValue={s.protocol ?? ''}
              />
            </label>
            {['success', 'exception'].map((kind, i) => {
              const initial = (i ? s.exception_step : s.success_step) || ''
              return (
                <label key={kind}>
                  {i ? 'On sample failure' : 'On instrument success'}
                  <select
                    name={id + '-' + kind}
                    disabled={stale}
                    defaultValue={initial}
                    data-initial={initial}
                    className="block border rounded-md w-full p-2 mt-1 bg-background"
                  >
                    <option value="">Hold for review</option>
                    {s.next
                      .filter((t) => workflow.steps[t].status === 'in-progress')
                      .map((t) => (
                        <option key={t} value={t}>
                          {workflow.steps[t].label}
                        </option>
                      ))}
                  </select>
                </label>
              )
            })}
          </fieldset>
        ))}
        {!!error && !superseded && (
          <div className="text-destructive" role="alert">
            {errorMessage(error)}
            {stale && (
              <Button variant="link" onClick={onRefresh} type="button">
                Reload workflows
              </Button>
            )}
          </div>
        )}
        <div className="flex gap-2">
          <Button type="submit" disabled={saving || stale}>
            {saving
              ? 'Publishing…'
              : 'Publish version ' + (workflow.version + 1)}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </Button>
        </div>
      </form>
    </>
  )
}
