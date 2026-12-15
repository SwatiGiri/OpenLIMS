import { ArrowRight, ChevronRight, FlaskConical, GitBranch, Inbox, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { api, errorMessage } from './api'
import type { ContainerType, Instrument, ReagentLot, Sample, SampleDetail, SampleType, Status, StepRequirements, Workflow } from './api'
import { stepKey } from './Batches'
import { formatInventoryDate } from './Inventory'

export const statuses: Record<Status, string> = {
  unassigned: 'Unassigned',
  'in-progress': 'In progress',
  completed: 'Completed',
  failed: 'Failed',
}

export const sampleTypes: Record<SampleType, string> = {
  blood: 'Blood',
  tissue: 'Tissue',
  plasma: 'Plasma',
  other: 'Other',
}

export const containers: Record<ContainerType, string> = {
  tube: 'Tube',
  '96-well-plate': '96-well plate',
  other: 'Other',
}

const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const timeFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })

export function StatusBadge({ status }: { status: Status }) {
  return <span className={'status status-' + status}><span />{statuses[status]}</span>
}

interface SampleListProps {
  onBatch: (samples: Sample[]) => void
  onBulk?: (samples: Sample[]) => void
  busy: boolean
  title: string
  samples: Sample[]
  selected: number | null
  search: string
  onSearch: (search: string) => void
  onSelect: (sample: Sample) => void
}

export function SampleList({ onBatch, onBulk, busy, title, samples, selected, search, onSearch, onSelect }: SampleListProps) {
  const [selectMode, setSelectMode] = useState(false)
  const [checked, setChecked] = useState<Set<number>>(new Set())
  const query = search.trim().toLowerCase()
  const matches = samples.filter((sample) =>
    [sample.accession, sampleTypes[sample.sample_type], containers[sample.container_type]]
      .some((value) => value.toLowerCase().includes(query)),
  )

  const chosen = samples.filter(sample => checked.has(sample.id))
  const visibleCount = matches.filter(sample => checked.has(sample.id)).length
  const selecting = selectMode || chosen.length > 0
  const batchHint = chosen.some(sample => !sample.workflow_id)
    ? 'Use Bulk actions to assign a workflow to unassigned samples before creating a batch.'
    : chosen.length < 2 ? 'Select at least two samples to create a batch.'
    : chosen.some(sample => stepKey(sample) !== stepKey(chosen[0]))
      ? 'To create a batch, select samples at the same workflow version and step.' : ''

  function setSelection(items: Sample[], include: boolean) {
    setChecked(previous => {
      const next = new Set(previous)
      for (const item of items) {
        if (include) next.add(item.id)
        else next.delete(item.id)
      }
      return next
    })
  }

  return (
    <section className="panel queue" aria-labelledby="queue-title">
      <div className="panel-heading">
        <h2 id="queue-title">{title}</h2>
        <span className="count">{matches.length}</span>
        <button type="button" className="button secondary select-mode" disabled={busy}
          aria-pressed={selecting} onClick={() => {
            setSelectMode(!selecting)
            setChecked(new Set())
          }}>{selecting ? 'Cancel selection' : 'Select samples'}</button>
      </div>
      <div className="search-wrap">
        <label className="search">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label="Search samples" placeholder="Search by ID, type or container"
            value={search} onChange={event => onSearch(event.target.value)} />
        </label>
      </div>
      {selecting && <div className="bulk-toolbar">
        <strong aria-live="polite">{chosen.length} selected</strong>
        {chosen.length > visibleCount && <button type="button" className="text-button" onClick={() => onSearch('')}>
          Show all ({chosen.length - visibleCount} hidden by search)
        </button>}
        <button className="text-button" type="button" onClick={() => setChecked(new Set())}>Clear</button>
        {onBulk ? <>
          <button className="button secondary" type="button" disabled={busy || !!batchHint} onClick={() => onBatch(chosen)}>Create batch</button>
          <button className="button primary" type="button" disabled={busy || !chosen.length} onClick={() => onBulk(chosen)}>Bulk actions</button>
          {batchHint && <small>{batchHint}</small>}
        </> : <>
          <small>Choose a selected ID to review its record. Only lab users can create batches or change workflows.</small>
          {chosen.map(sample => <button type="button" className="button secondary" key={sample.id}
            aria-current={selected === sample.id ? 'true' : undefined}
            onClick={() => onSelect(sample)}>{sample.accession}</button>)}
        </>}
      </div>}
      <div className="queue-labels">
        <span><input type="checkbox" aria-label="Select all matching samples"
          disabled={busy || !matches.length} checked={!!matches.length && visibleCount === matches.length}
          ref={input => { if (input) input.indeterminate = visibleCount > 0 && visibleCount < matches.length }}
          onChange={event => setSelection(matches, event.target.checked)} />Sample</span>
        <span>Status</span>
      </div>
      {matches.length === 0 ? (
        <div className="empty"><Inbox size={23} /><p>{query ? 'No matching samples' : 'No samples in this queue'}</p></div>
      ) : (
        <ul className="sample-list">
          {matches.map((sample) => (
            <li key={sample.id} className="selectable-sample">
              <input type="checkbox" aria-label={'Select ' + sample.accession} disabled={busy}
                checked={checked.has(sample.id)} onChange={event => setSelection([sample], event.target.checked)} />
              <button type="button" className={'sample-row' + ((selecting ? checked.has(sample.id) : selected === sample.id) ? ' selected' : '')}
                aria-current={!selecting && selected === sample.id ? 'true' : undefined}
                aria-pressed={selecting ? checked.has(sample.id) : undefined}
                onClick={event => {
                  if (busy) return
                  if (selecting || event.metaKey || event.ctrlKey) {
                    setSelection([sample], !checked.has(sample.id))
                  } else onSelect(sample)
                }}>
                <span className="sample-row-main">
                  <strong>{sample.accession}</strong>
                  <small>{sampleTypes[sample.sample_type]} <span aria-hidden="true">·</span> {containers[sample.container_type]}</small>
                  {sample.current_step_label && <small>{sample.current_step_label}</small>}
                </span>
                <StatusBadge status={sample.status} />
                {!selecting && <ChevronRight className="row-chevron" size={15} aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

type Mutate = (action: () => Promise<SampleDetail>, targetId?: number) => Promise<boolean>

export function SampleRecord({ sample, workflows, busy, canProcess, mutate }: {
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
  const next = run && current ? current.next : []
  const selectedStep = run?.workflow.steps[target]
  const selectedWorkflowId = workflows.some((workflow) => String(workflow.id) === workflowId)
    ? workflowId : workflows[0] ? String(workflows[0].id) : ''

  function assign(event: FormEvent) {
    event.preventDefault()
    void mutate(() => api.assign(sample.id, Number(selectedWorkflowId)), sample.id)
  }

  async function transition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!run || !target) return
    const data = new FormData(event.currentTarget)
    const number = (key: string) => {
      const value = data.get(key)
      return value ? Number(value) : null
    }
    const saved = await mutate(() => api.transition(sample.id, {
      revision: run.revision,
      to_step: target,
      note: String(data.get('note') ?? '').trim() || null,
      volume_ul: number('volume'),
      concentration_ng_ul: number('concentration'),
      reagent_lot_id: number('reagent_lot_id'),
      instrument_id: number('instrument_id'),
    }), sample.id)
    if (!saved) setInventoryRefresh((count) => count + 1)
  }

  return (
    <section className="panel record" aria-labelledby="record-title">
      <div className="record-heading">
        <div className="record-identity">
          <span className="record-icon"><FlaskConical size={22} aria-hidden="true" /></span>
          <div><div className="record-label">Sample record</div><h2 id="record-title">{sample.accession}</h2></div>
        </div>
        <StatusBadge status={sample.status} />
      </div>
      <dl className="facts">
        <div><dt>Sample type</dt><dd>{sampleTypes[sample.sample_type]}</dd></div>
        <div><dt>Container</dt><dd>{containers[sample.container_type]}</dd></div>
        <div><dt>Received</dt><dd>{dateFormat.format(new Date(sample.received_at))}</dd></div>
        <div><dt>Expires</dt><dd>{sample.expires_on ? dateFormat.format(new Date(sample.expires_on + 'T00:00:00')) : '—'}</dd></div>
      </dl>

      <div className="record-section">
        <h3>Workflow</h3>
        {run ? (
          <>
            <div className="workflow-summary">
              <GitBranch size={18} aria-hidden="true" />
              <div><strong>{run.workflow.name}</strong><small>Version {run.workflow.version}</small></div>
              <span className="current-step">{current?.label}</span>
            </div>
            {canProcess && next.length > 0 && (
              <form className="transition-form" onSubmit={transition}>
                <label>Next step
                  <select value={target} onChange={(event) => setTarget(event.target.value)} required>
                    <option value="">Choose a step</option>
                    {next.map((step) => <option key={step} value={step}>{run.workflow.steps[step].label}</option>)}
                  </select>
                </label>
                {selectedStep && (
                  <>
                    {current && (current.reagent_type || current.instrument_type) && <StepInventory
                      requirements={current} required={selectedStep.status !== 'failed'} refresh={inventoryRefresh} />}
                    <div className="form-grid">
                      <label>Volume (µL)<input name="volume" type="number" min="0" step="any" /></label>
                      <label>Concentration (ng/µL)<input name="concentration" type="number" min="0" step="any" /></label>
                    </div>
                    <label>{selectedStep.status === 'failed' ? 'Failure reason' : 'Note (optional)'}
                      <textarea name="note" rows={2} maxLength={500} required={selectedStep.status === 'failed'} />
                    </label>
                    <button className="button primary" type="submit" disabled={busy}>Move sample <ArrowRight size={15} /></button>
                  </>
                )}
              </form>
            )}
          </>
        ) : canProcess ? (
          <form className="assign-form" onSubmit={assign}>
            <label className="sr-only" htmlFor="workflow-choice">Workflow to assign</label>
            <select id="workflow-choice" value={selectedWorkflowId} onChange={(event) => setWorkflowId(event.target.value)}
              disabled={!workflows.length}>
              {workflows.length ? workflows.map((workflow) => (
                <option key={workflow.id} value={workflow.id}>{workflow.name} · v{workflow.version}</option>
              )) : <option value="">No workflows available</option>}
            </select>
            <button className="button primary" type="submit" disabled={busy || !selectedWorkflowId}>
              Assign workflow <ArrowRight size={15} />
            </button>
          </form>
        ) : <p className="sample-help">No workflow assigned.</p>}
      </div>

      <div className="record-section">
        <h3>Activity</h3>
        <ol className="timeline">
          {run && [...run.events].reverse().map((event) => (
            <li key={event.id}>
              <span className={'activity-dot status-' + run.workflow.steps[event.to_step].status} />
              <div>
                <strong>{event.from_step ? 'Moved to ' + run.workflow.steps[event.to_step].label : 'Workflow assigned'}</strong>
                <EventTime date={event.occurred_at} actor={event.actor.name} />
                {event.note && <p>{event.note}</p>}
                <div className="measurements">
                  {event.volume_ul !== null && <span>{event.volume_ul} µL</span>}
                  {event.concentration_ng_ul !== null && <span>{event.concentration_ng_ul} ng/µL</span>}
                  {event.reagent_lot && <span>{event.reagent_lot.name} · Lot {event.reagent_lot.lot_number}</span>}
                  {event.instrument && <span>Instrument {event.instrument.instrument_id}
                    {event.instrument_calibration_expires_on && ' · Calibration valid through ' + formatInventoryDate(event.instrument_calibration_expires_on)}
                  </span>}
                </div>
              </div>
            </li>
          ))}
          <li><span className="activity-dot status-unassigned" />
            <div><strong>Sample received</strong><EventTime date={sample.received_at} actor={sample.received_by.name} /></div>
          </li>
        </ol>
      </div>
    </section>
  )
}

export function StepInventory({ requirements, required, refresh }: {
  requirements: StepRequirements
  required: boolean
  refresh: number
}) {
  const { reagent_type: reagentType, instrument_type: instrumentType } = requirements
  const [lots, setLots] = useState<ReagentLot[]>([])
  const [instruments, setInstruments] = useState<Instrument[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setLots([])
    setInstruments([])
    Promise.all([
      reagentType ? api.reagents(controller.signal, reagentType) : [],
      instrumentType ? api.instruments(controller.signal, instrumentType) : [],
    ])
      .then(([matches, equipment]) => {
        if (controller.signal.aborted) return
        setLots(matches)
        setInstruments(equipment)
      })
      .catch((error) => { if (!controller.signal.aborted) setError(errorMessage(error)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [reagentType, instrumentType, refresh, retry])

  return (
    <>
      {error && <p className="notice error" role="alert">{error}
        <button className="text-button" type="button" onClick={() => setRetry((count) => count + 1)}>Retry</button>
      </p>}
      <div className="step-inventory" aria-busy={loading}>
        {reagentType && <label>Reagent lot · {reagentType}
          <select name="reagent_lot_id" defaultValue="" required={required}>
            <option value="">{!required ? 'None (optional)' : 'Choose a reagent lot'}</option>
            {lots.map((lot) => <option key={lot.id} value={lot.id}>{lot.name} · {lot.lot_number} · Expires {formatInventoryDate(lot.expires_on)}</option>)}
          </select>
          {!loading && !error && !lots.length && <small>No matching active reagent lots.</small>}
        </label>}
        {instrumentType && <label>Instrument · {instrumentType}
          <select name="instrument_id" defaultValue="" required={required}>
            <option value="">{!required ? 'None (optional)' : 'Choose an instrument'}</option>
            {instruments.map((instrument) => <option key={instrument.id} value={instrument.id}>{instrument.instrument_id} · Valid through {formatInventoryDate(instrument.calibration_expires_on)}</option>)}
          </select>
          {!loading && !error && !instruments.length && <small>No matching active instruments.</small>}
        </label>}
        {loading && <p className="sample-help" role="status">Loading available inventory…</p>}
      </div>
    </>
  )
}

function EventTime({ date, actor }: { date: string; actor: string }) {
  const time = new Date(date)
  return <div className="event-meta">{actor} <span aria-hidden="true">·</span> <time dateTime={date}>{dateFormat.format(time)}, {timeFormat.format(time)}</time></div>
}

export function NewSampleDialog({ busy, error, onClose, mutate }: {
  busy: boolean
  error: string
  onClose: () => void
  mutate: Mutate
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const saved = await mutate(() => api.register({
      accession: String(data.get('accession')),
      sample_type: data.get('sample_type') as SampleType,
      container_type: data.get('container_type') as ContainerType,
      expires_on: String(data.get('expires_on') ?? '') || null,
    }))
    if (saved) onClose()
  }

  return (
    <dialog ref={dialog} aria-labelledby="new-sample-title" onCancel={(event) => {
      event.preventDefault()
      if (!busy) onClose()
    }}>
      <form className="new-sample-form" onSubmit={submit}>
        <div className="dialog-heading">
          <div><h2 id="new-sample-title">Register sample</h2><p>Enter the sample details at receipt.</p></div>
          <button className="icon-button" type="button" aria-label="Close registration" disabled={busy} onClick={onClose}><X size={21} /></button>
        </div>
        {error && <div className="notice error" role="alert">{error}</div>}
        <label>Sample ID
          <input autoFocus name="accession" placeholder="e.g. OL-1005" maxLength={40} required aria-describedby="sample-id-help" />
          <small id="sample-id-help">Use letters, numbers, and hyphens.</small>
        </label>
        <div className="form-grid">
          <label>Sample type<select name="sample_type" defaultValue="" required><option value="" disabled>Select a type</option><Options values={sampleTypes} /></select></label>
          <label>Container<select name="container_type" defaultValue="" required><option value="" disabled>Select a container</option><Options values={containers} /></select></label>
        </div>
        <label>Expiration date (optional)<input type="date" name="expires_on" /></label>
        <div className="dialog-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="button primary" disabled={busy}>{busy ? 'Registering…' : 'Register sample'}</button>
        </div>
      </form>
    </dialog>
  )
}

function Options({ values }: { values: Record<string, ReactNode> }) {
  return Object.entries(values).map(([value, label]) => <option key={value} value={value}>{label}</option>)
}
