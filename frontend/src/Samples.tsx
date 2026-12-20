import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useForm } from '@tanstack/react-form'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  api,
  errorMessage,
  type ContainerType,
  type SampleDetail,
  type SampleType,
  type StepRequirements,
  type Workflow,
} from './api'
import { formatInventoryDate } from './inventoryDate'
import { containers, sampleTypes } from './SamplesFields'
import { Button } from './system/ui/button'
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
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from './system/ui/dialog'
import {
  Timeline,
  TimelineItem,
  TimelineHeader,
  TimelineTitle,
  TimelineIndicator,
  TimelineContent,
  TimelineDate,
  TimelineSeparator,
} from './system/ui/timeline'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './system/ui/tabs'

export { StatusBadge, containers, sampleTypes, statuses } from './SamplesFields'
export { SampleList } from './SamplesGrid'

const timestamp = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const field = 'grid gap-1.5 text-sm font-medium'
const control =
  'rounded-lg border px-2 py-1.5 w-full min-w-0 font-normal text-sm border-input bg-background'
type Mutate = (
  action: () => Promise<SampleDetail>,
  targetId?: number,
) => Promise<boolean>
type Event = NonNullable<SampleDetail['run']>['events'][number]

function Evidence({ event: e }: { event: Event }) {
  const lot =
    e.reagent_lot && `${e.reagent_lot.name} · Lot ${e.reagent_lot.lot_number}`
  const instrument = e.instrument && `Instrument ${e.instrument.instrument_id}`
  const linkStyle = 'h-auto px-0 whitespace-normal break-all'

  return (
    <div className="text-sm space-y-1">
      {e.volume_ul !== null && <p>Volume · {e.volume_ul} µL</p>}
      {e.concentration_ng_ul !== null && (
        <p>Concentration · {e.concentration_ng_ul} ng/µL</p>
      )}
      {e.reagent_lot && (
        <p>
          {e.reagent_lot_id ? (
            <Button variant="link" asChild className={linkStyle}>
              <Link
                to="/inventory/reagents/$lotId"
                params={{ lotId: String(e.reagent_lot_id) }}
              >
                {lot}
                <ArrowUpRight />
              </Link>
            </Button>
          ) : (
            lot
          )}{' '}
          · Expires {formatInventoryDate(e.reagent_lot.expires_on)}
        </p>
      )}
      {e.instrument && (
        <p>
          {e.instrument_id ? (
            <Button variant="link" asChild className={linkStyle}>
              <Link
                to="/inventory/instruments/$instrumentId"
                params={{ instrumentId: String(e.instrument_id) }}
              >
                {instrument}
                <ArrowUpRight />
              </Link>
            </Button>
          ) : (
            instrument
          )}
          {e.instrument_calibrated_on &&
            ' · Calibrated ' + formatInventoryDate(e.instrument_calibrated_on)}
          {e.instrument_calibration_expires_on &&
            ' · Valid through ' +
              formatInventoryDate(e.instrument_calibration_expires_on)}
        </p>
      )}
    </div>
  )
}

export function SampleRecord({
  sample,
  workflows,
  busy,
  canProcess,
  mutate,
}: {
  sample: SampleDetail
  workflows: Workflow[]
  busy: boolean
  canProcess: boolean
  mutate: Mutate
}) {
  const [target, setTarget] = useState('')
  const [workflowId, setWorkflowId] = useState('')
  const [inventoryRefresh, setInventoryRefresh] = useState(0)
  const run = sample.run
  const current = run?.workflow.steps[run.current_step]
  const next = current?.next ?? []
  const selectedStep =
    target && next.includes(target) ? run?.workflow.steps[target] : undefined
  const failed = selectedStep?.status === 'failed'
  const events = run?.events.slice().reverse() ?? []
  const evidence = events.filter(
    (e) =>
      e.volume_ul !== null ||
      e.concentration_ng_ul !== null ||
      e.instrument ||
      e.reagent_lot,
  )
  const selectedWorkflowId = workflows.some((w) => String(w.id) === workflowId)
    ? workflowId
    : ''
  const facts = [
    ['Sample type', sampleTypes[sample.sample_type]],
    ['Container', containers[sample.container_type]],
    ['Received by', sample.received_by.name],
    ['Received', timestamp.format(new Date(sample.received_at))],
    [
      'Expires',
      sample.expires_on ? formatInventoryDate(sample.expires_on) : '—',
    ],
  ]

  async function transition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!run || !selectedStep || busy) return
    const data = new FormData(event.currentTarget)
    const number = (key: string) => {
      const value = data.get(key)
      return value ? Number(value) : null
    }
    const saved = await mutate(
      () =>
        api.transition(sample.id, {
          revision: run.revision,
          to_step: target,
          note: String(data.get('note') ?? '').trim() || null,
          volume_ul: number('volume'),
          concentration_ng_ul: number('concentration'),
          reagent_lot_id: number('reagent_lot_id'),
          instrument_id: number('instrument_id'),
        }),
      sample.id,
    )
    if (!saved) setInventoryRefresh((count) => count + 1)
  }

  return (
    <Tabs defaultValue="Overview" className="w-full gap-5 break-words">
      <TabsList variant="line" className="w-full justify-start border-b">
        {['Overview', 'Traceability', 'Activity'].map((t) => (
          <TabsTrigger key={t} value={t}>
            {t}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="Overview" className="space-y-5">
        {sample.status === 'failed' && events[0]?.note && (
          <div className="rounded-lg bg-red-50 p-3 text-red-900">
            <strong>Failure reason</strong>
            <p>{events[0].note}</p>
          </div>
        )}
        <div className="space-y-3">
          {run ? (
            <>
              <div className="flex justify-between gap-2 items-center">
                <h3 className="font-semibold">{current?.label}</h3>
                <Link
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                  to="/workflows/$id"
                  params={{ id: String(run.workflow.id) }}
                >
                  {run.workflow.name} · v{run.workflow.version}
                  <ArrowUpRight className="size-4" />
                </Link>
              </div>
              {canProcess && next.length > 0 && (
                <form onSubmit={transition}>
                  <fieldset disabled={busy} className="grid gap-3">
                    <Select
                      value={selectedStep ? target : ''}
                      onValueChange={setTarget}
                      disabled={busy}
                    >
                      <SelectTrigger className="w-full" aria-label="Next step">
                        <SelectValue placeholder="Choose next step" />
                      </SelectTrigger>
                      <SelectContent>
                        {next.map((id) => (
                          <SelectItem key={id} value={id}>
                            {run.workflow.steps[id].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {selectedStep && (
                      <>
                        {current &&
                          (current.reagent_type || current.instrument_type) && (
                            <StepInventory
                              requirements={current}
                              required={!failed}
                              refresh={inventoryRefresh}
                            />
                          )}
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className={field}>
                            Volume (µL)
                            <Input
                              name="volume"
                              type="number"
                              min="0"
                              step="any"
                            />
                          </label>
                          <label className={field}>
                            Concentration (ng/µL)
                            <Input
                              name="concentration"
                              type="number"
                              min="0"
                              step="any"
                            />
                          </label>
                        </div>
                        <label className={field}>
                          {failed ? 'Failure reason' : 'Note (optional)'}
                          <textarea
                            key={failed ? 'failure' : 'note'}
                            className={control}
                            name="note"
                            rows={2}
                            maxLength={500}
                            required={failed}
                            onChange={(e) =>
                              e.target.setCustomValidity(
                                failed && !e.target.value.trim()
                                  ? 'Enter a reason.'
                                  : '',
                              )
                            }
                          />
                        </label>
                        <Button
                          variant={failed ? 'destructive' : 'default'}
                          className="justify-self-end"
                          type="submit"
                          disabled={busy}
                        >
                          Move to {selectedStep.label} <ArrowRight />
                        </Button>
                      </>
                    )}
                  </fieldset>
                </form>
              )}
            </>
          ) : canProcess ? (
            <form
              className="grid gap-3"
              onSubmit={(e) => {
                e.preventDefault()
                if (selectedWorkflowId && !busy)
                  void mutate(
                    () => api.assign(sample.id, Number(selectedWorkflowId)),
                    sample.id,
                  )
              }}
            >
              <Select
                value={selectedWorkflowId}
                disabled={!workflows.length || busy}
                onValueChange={setWorkflowId}
              >
                <SelectTrigger
                  aria-label="Workflow to assign"
                  className="w-full"
                >
                  <SelectValue
                    placeholder={
                      workflows.length
                        ? 'Choose a workflow'
                        : 'No workflows available'
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {workflows.map((w) => (
                    <SelectItem key={w.id} value={String(w.id)}>
                      {w.name} · v{w.version}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                className="justify-self-end"
                disabled={busy || !selectedWorkflowId}
                type="submit"
              >
                Assign workflow <ArrowRight />
              </Button>
            </form>
          ) : (
            <p className="text-muted-foreground">No workflow assigned.</p>
          )}
        </div>
        <dl className="divide-y border-t">
          {facts.map(([key, value]) => (
            <div key={key} className="grid grid-cols-[40%_1fr] py-3">
              <dt className="text-muted-foreground">{key}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </TabsContent>
      <TabsContent value="Traceability" className="space-y-3">
        <h3 className="font-semibold">Measurements and inventory</h3>
        {!evidence.length && (
          <p className="text-muted-foreground">
            No measurements or inventory recorded.
          </p>
        )}
        {evidence.map((e) => (
          <section key={e.id} className="border rounded-lg p-4 space-y-2">
            <h4 className="font-medium">
              {e.from_step
                ? run?.workflow.steps[e.from_step].label
                : 'Assignment'}
            </h4>
            <Evidence event={e} />
            <p className="text-xs text-muted-foreground">
              {timestamp.format(new Date(e.occurred_at))} · {e.actor.name}
            </p>
          </section>
        ))}
      </TabsContent>
      <TabsContent value="Activity">
        <Timeline value={events.length + 1}>
          {events.map((e, i) => (
            <TimelineItem key={e.id} step={i + 1}>
              <TimelineHeader>
                <TimelineDate>
                  {timestamp.format(new Date(e.occurred_at))} · {e.actor.name}
                </TimelineDate>
                <TimelineTitle>
                  {e.from_step
                    ? 'Moved to ' + run?.workflow.steps[e.to_step].label
                    : 'Workflow assigned · ' +
                      run?.workflow.name +
                      ' v' +
                      run?.workflow.version}
                </TimelineTitle>
              </TimelineHeader>
              <TimelineIndicator />
              <TimelineSeparator />
              <TimelineContent>
                {e.note && <p>{e.note}</p>}
                <Evidence event={e} />
              </TimelineContent>
            </TimelineItem>
          ))}
          <TimelineItem step={events.length + 1}>
            <TimelineHeader>
              <TimelineDate>
                {timestamp.format(new Date(sample.received_at))} ·{' '}
                {sample.received_by.name}
              </TimelineDate>
              <TimelineTitle>Sample received</TimelineTitle>
            </TimelineHeader>
            <TimelineIndicator />
          </TimelineItem>
        </Timeline>
      </TabsContent>
    </Tabs>
  )
}

export function StepInventory({
  requirements,
  required,
  refresh,
}: {
  requirements: StepRequirements
  required: boolean
  refresh: number
}) {
  const { reagent_type: reagent, instrument_type: instrument } = requirements
  const options = useQuery({
    queryKey: ['step-inventory', reagent, instrument, refresh],
    queryFn: async ({ signal }) =>
      Promise.all([
        reagent ? api.reagents(signal, reagent) : [],
        instrument ? api.instruments(signal, instrument) : [],
      ]),
    staleTime: 0,
  })
  const [lots, items] = options.data ?? [[], []]
  return (
    <div className="grid gap-3" aria-busy={options.isLoading}>
      {options.isError && (
        <p role="alert" className="text-destructive">
          {errorMessage(options.error)}{' '}
          <Button
            type="button"
            variant="link"
            onClick={() => options.refetch()}
          >
            Retry
          </Button>
        </p>
      )}
      {options.isLoading && <p role="status">Loading available inventory…</p>}
      {reagent && (
        <label className={field}>
          Reagent lot · {reagent}
          <select
            className={control}
            name="reagent_lot_id"
            defaultValue=""
            required={required}
          >
            <option value="">
              {required ? 'Choose a reagent lot' : 'None (optional)'}
            </option>
            {lots.map((lot) => (
              <option key={lot.id} value={lot.id}>
                {lot.name} · {lot.lot_number} · Expires{' '}
                {formatInventoryDate(lot.expires_on)}
              </option>
            ))}
          </select>
          {!options.isPending && !options.isError && !lots.length && (
            <small>No matching active reagent lots.</small>
          )}
        </label>
      )}
      {instrument && (
        <label className={field}>
          Instrument · {instrument}
          <select
            className={control}
            name="instrument_id"
            defaultValue=""
            required={required}
          >
            <option value="">
              {required ? 'Choose an instrument' : 'None (optional)'}
            </option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.instrument_id} · Valid through{' '}
                {formatInventoryDate(item.calibration_expires_on)}
              </option>
            ))}
          </select>
          {!options.isPending && !options.isError && !items.length && (
            <small>No matching active instruments.</small>
          )}
        </label>
      )}
    </div>
  )
}

export function NewSampleDialog({
  busy,
  error,
  onClose,
  mutate,
}: {
  busy: boolean
  error: string
  onClose: () => void
  mutate: Mutate
}) {
  const form = useForm({
    defaultValues: {
      accession: '',
      sample_type: '',
      container_type: '',
      expires_on: '',
    },
    onSubmit: async ({ value }) => {
      await mutate(() =>
        api.register({
          ...value,
          accession: value.accession.trim(),
          sample_type: value.sample_type as SampleType,
          container_type: value.container_type as ContainerType,
          expires_on: value.expires_on || null,
        }),
      )
    },
  })
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent
        className="max-h-[94dvh] overflow-auto"
        showCloseButton={!busy}
      >
        <DialogTitle>Register sample</DialogTitle>
        <DialogDescription>
          Enter the sample details at receipt.
        </DialogDescription>
        {error && (
          <p className="text-destructive" role="alert">
            {error}
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy) void form.handleSubmit()
          }}
        >
          <fieldset className="grid gap-4" disabled={busy}>
            <form.Field
              name="accession"
              validators={{
                onSubmit: ({ value }) =>
                  /^[a-z0-9][a-z0-9-]{0,39}$/i.test(value.trim())
                    ? undefined
                    : 'Start with a letter or number. Use only letters, numbers and hyphens.',
              }}
            >
              {(f) => (
                <label className={field}>
                  Sample ID
                  <Input
                    placeholder="e.g. OL-1005"
                    maxLength={40}
                    value={f.state.value}
                    onChange={(e) => f.handleChange(e.target.value)}
                  />
                  {f.state.meta.errors.length > 0 && (
                    <span className="text-destructive" role="alert">
                      {f.state.meta.errors.join(' ')}
                    </span>
                  )}
                </label>
              )}
            </form.Field>
            {(['sample_type', 'container_type'] as const).map((k) => {
              const name = k === 'sample_type' ? 'Sample type' : 'Container'
              return (
                <form.Field
                  key={k}
                  name={k}
                  validators={{
                    onSubmit: ({ value }) =>
                      value
                        ? undefined
                        : 'Choose a ' + name.toLowerCase() + '.',
                  }}
                >
                  {(f) => (
                    <div className={field}>
                      <span>{name}</span>
                      <Select
                        value={f.state.value}
                        disabled={busy}
                        onValueChange={(v) => f.handleChange(v)}
                      >
                        <SelectTrigger aria-label={name} className="w-full">
                          <SelectValue
                            placeholder={'Choose a ' + name.toLowerCase()}
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(
                            k === 'sample_type' ? sampleTypes : containers,
                          ).map(([id, label]) => (
                            <SelectItem key={id} value={id}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {f.state.meta.errors.length > 0 && (
                        <span className="text-destructive" role="alert">
                          {f.state.meta.errors.join(' ')}
                        </span>
                      )}
                    </div>
                  )}
                </form.Field>
              )
            })}
            <form.Field name="expires_on">
              {(f) => (
                <label className={field}>
                  Expiration date (optional)
                  <Input
                    type="date"
                    value={f.state.value}
                    onChange={(e) => f.handleChange(e.target.value)}
                  />
                </label>
              )}
            </form.Field>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={busy}>
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" disabled={busy}>
                {busy ? 'Registering…' : 'Register sample'}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}
