import { usePendingWrite } from './navigationGuard'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api, errorMessage } from './api'
import type { Batch, Sample, Workflow } from './api'

export function stepKey(sample: Sample) {
  return sample.workflow_id
    ? sample.workflow_id + ':' + sample.current_step
    : ''
}

export function CreateBatchDialog({
  samples,
  workflow,
  onClose,
}: {
  samples: Sample[]
  workflow: Workflow
  onClose: (batch?: Batch) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const save = usePendingWrite()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const step = samples[0].current_step!
  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const name = String(new FormData(event.currentTarget).get('name')).trim()
    if (!name) return setError('Enter a batch name.')
    setBusy(true)
    try {
      onClose(
        await save(() =>
          api.createBatch({
            name,
            workflow_id: workflow.id,
            step,
            sample_ids: samples.map((sample) => sample.id),
          }),
        ),
      )
    } catch (error) {
      setError(errorMessage(error))
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="create-batch"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <form className="new-sample-form" onSubmit={submit}>
        <div className="dialog-heading">
          <div>
            <h2 id="create-batch">Create batch</h2>
            <p>
              {workflow.name} · v{workflow.version} ·{' '}
              {workflow.steps[step].label}
            </p>
          </div>
        </div>
        <label>
          Batch name
          <input
            name="name"
            autoFocus
            required
            maxLength={100}
            disabled={busy}
          />
        </label>
        <div className="bulk-summary">
          <strong>{samples.length} samples</strong>
          <p>{samples.map((sample) => sample.accession).join(', ')}</p>
        </div>
        <p className="sample-help">
          Membership stays fixed as samples move between steps. Creating a batch
          leaves their workflow unchanged.
        </p>
        {error && (
          <div role="alert" className="notice error">
            {error}
          </div>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => onClose()}
          >
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? 'Creating…' : 'Create batch'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

import { Link } from '@tanstack/react-router'
import { useWorkspace } from './workspace'
import { Input } from './system/ui/input'
import { ChevronRight } from 'lucide-react'
export function BatchIndex() {
  const { batches, batchesPending, samples, workflows, batchError } =
    useWorkspace()
  const [filter, set] = useState('')
  const records = new Map(samples.map((r) => [r.id, r]))
  const matches = batches.filter((b) =>
    b.name.toLowerCase().includes(filter.trim().toLowerCase()),
  )
  return (
    <>
      <h1 className="text-[26px] font-semibold tracking-tight">Batches</h1>
      <Link to="/instrument-runs" className="text-primary text-sm underline">Instrument worklists and runs</Link>
      <Input
        placeholder="Filter batches…"
        aria-label="Filter batches"
        className="max-w-sm"
        value={filter}
        onChange={(e) => set(e.target.value)}
      />
      <div className="divide-y border rounded-xl">
        {matches.map((b) => {
          const w = workflows.find((w) => w.id === b.workflow_id)
          const count = b.sample_ids.filter(
            (id) => records.get(id)?.status === 'in-progress',
          ).length
          return (
            <Link
              key={b.id}
              to="/batches/$batchId"
              params={{ batchId: String(b.id) }}
              className="flex items-center gap-3 p-5 hover:bg-muted/60 flex-wrap"
            >
              <div className="mr-auto">
                <strong className="font-medium">{b.name}</strong>
                <p className="text-muted-foreground text-xs mt-1">
                  {w?.name} · v{w?.version} · {b.created_by} ·{' '}
                  {new Date(b.created_at).toLocaleDateString()}
                </p>
              </div>
              <span>
                {count} in progress · {b.sample_ids.length} total
              </span>
              <ChevronRight className="size-4" />
            </Link>
          )
        })}
        {!matches.length && (
          <p className="p-6 text-muted-foreground">
            {batchesPending
              ? 'Loading batches…'
              : batchError
                ? 'Batches unavailable'
                : filter
                  ? 'No matches'
                  : 'No batches yet. Select samples at the same workflow step to create one.'}
          </p>
        )}
      </div>
    </>
  )
}
