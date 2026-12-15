import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { RefreshCw } from 'lucide-react'
import { api, errorMessage } from './api'
import type { SearchTarget } from './search'
import type { Batch, Sample, Workflow } from './api'

export function stepKey(sample: Sample) {
  return sample.workflow_id ? sample.workflow_id + ':' + sample.current_step : ''
}

export function BatchFilters({ target, batches, batch, workflows, members, step, disabled, onBatch, onStep, onRefresh }: {
  target?: SearchTarget
  batches: Batch[]
  batch?: Batch
  workflows: Workflow[]
  members: Sample[]
  step: string
  disabled: boolean
  onBatch: (batch?: Batch) => void
  onStep: (step: string) => void
  onRefresh: () => void
}) {
  const counts = new Map<string, number>()
  for (const sample of members) {
    const key = stepKey(sample)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const workflow = workflows.find(item => item.id === batch?.workflow_id)
  return <section {...target?.('batch', batch?.id ?? null)} className="panel batch-filters" aria-label="Batch tracking">
    <label>Batch
      <select disabled={disabled} value={batch?.id ?? ''} onChange={event => onBatch(batches.find(item => item.id === Number(event.target.value)))}>
        <option value="">All samples</option>
        {batches.map(item => <option key={item.id} value={item.id}>{item.name} ({item.sample_ids.length})</option>)}
      </select>
    </label>
    <label>Current workflow step
      <select disabled={disabled} value={step} onChange={event => onStep(event.target.value)}>
        <option value="">All steps ({members.length})</option>
        {(workflow ? [workflow] : workflows).map(item => <optgroup key={item.id} label={item.name + ' · v' + item.version}>
          {Object.entries(item.steps).map(([id, details]) => {
            const key = item.id + ':' + id
            return <option key={key} value={key}>{!batch && item.name + ' v' + item.version + ' · '}{details.label} ({counts.get(key) ?? 0})</option>
          })}
        </optgroup>)}
      </select>
    </label>
    <button type="button" className="button secondary" disabled={disabled} onClick={onRefresh} aria-label="Refresh samples and batches"><RefreshCw size={16} /></button>
    {batch && workflow && <div className="batch-progress">
      <p>{workflow.name} · v{workflow.version} · Created at {workflow.steps[batch.step].label} by {batch.created_by} on {new Date(batch.created_at).toLocaleDateString()}</p>
      {Object.entries(workflow.steps).map(([id, details]) => {
        const key = workflow.id + ':' + id
        return <button type="button" disabled={disabled} aria-pressed={step === key} key={id}
          onClick={() => onStep(step === key ? '' : key)}>{details.label} <strong>{counts.get(key) ?? 0}</strong></button>
      })}
    </div>}
  </section>
}

export function CreateBatchDialog({ samples, workflow, onClose }: {
  samples: Sample[]
  workflow: Workflow
  onClose: (batch?: Batch) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const step = samples[0].current_step!
  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name')).trim()
    if (!name) return setError('Enter a batch name.')
    setBusy(true)
    try {
      onClose(await api.createBatch({ name, workflow_id: workflow.id, step, sample_ids: samples.map(sample => sample.id) }))
    } catch (error) {
      setError(errorMessage(error))
      setBusy(false)
    }
  }

  return <dialog ref={dialog} aria-labelledby="create-batch" onCancel={event => {
    event.preventDefault()
    if (!busy) onClose()
  }}>
    <form className="new-sample-form" onSubmit={submit}>
      <div className="dialog-heading"><div>
        <h2 id="create-batch">Create batch</h2>
        <p>{workflow.name} · v{workflow.version} · {workflow.steps[step].label}</p>
      </div></div>
      <label>Batch name<input name="name" autoFocus required maxLength={100} disabled={busy} /></label>
      <div className="bulk-summary"><strong>{samples.length} samples</strong>
        <p>{samples.map(sample => sample.accession).join(', ')}</p>
      </div>
      <p className="sample-help">Membership stays fixed as samples move between steps. Creating a batch leaves their workflow unchanged.</p>
      {error && <div role="alert" className="notice error">{error}</div>}
      <div className="dialog-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={() => onClose()}>Cancel</button>
        <button type="submit" className="button primary" disabled={busy}>{busy ? 'Creating…' : 'Create batch'}</button>
      </div>
    </form>
  </dialog>
}
