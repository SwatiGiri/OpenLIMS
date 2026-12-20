import { usePendingWrite } from './navigationGuard'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api, errorMessage } from './api'
import type { Sample, SampleDetail, Workflow } from './api'
import { applyBulk, bulkActions } from './bulk'
import { StepInventory } from './Samples'

interface Props {
  samples: Sample[]
  workflows: Workflow[]
  onSaved: () => void
  onClose: (completed: boolean) => void
}

export function BulkDialog({ samples, workflows, onSaved, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [details, setDetails] = useState<SampleDetail[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [choice, setChoice] = useState('')
  const save = usePendingWrite()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Awaited<ReturnType<typeof applyBulk>>>()

  useEffect(() => {
    dialog.current?.showModal()
    const controller = new AbortController()
    async function load() {
      const records = []
      for (const sample of samples) {
        if (sample.status === 'in-progress')
          records.push(await api.sample(sample.id, controller.signal))
      }
      if (!controller.signal.aborted) setDetails(records)
    }
    void load().catch((error) => {
      if (!controller.signal.aborted) setLoadError(errorMessage(error))
    })
    return () => controller.abort()
  }, [samples])

  const actions = bulkActions(samples, workflows, details ?? [])
  const action = choice === '' ? undefined : actions[Number(choice)]
  const move = action?.move
  const failed =
    action && move && action.workflow.steps[move.to].status === 'failed'
  const skipped = samples.filter(
    (sample) => !action?.samples.some((item) => item.id === sample.id),
  )

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action || busy || result) return
    const data = new FormData(event.currentTarget)
    const note = String(data.get('note') ?? '').trim()
    if (failed && !note) return
    setBusy(true)
    const outcome = await save(() =>
      applyBulk(action, (sample) =>
        move
          ? api.transition(sample.id, {
              revision: move.revisions.get(sample.id)!,
              to_step: move.to,
              note: note || null,
              reagent_lot_id: Number(data.get('reagent_lot_id')) || null,
              instrument_id: Number(data.get('instrument_id')) || null,
              volume_ul: null,
              concentration_ng_ul: null,
            })
          : api.assign(sample.id, action.workflow.id),
      ),
    )
    setResult(outcome)
    onSaved()
    setBusy(false)
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="bulk-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose(!!result)
      }}
    >
      <form className="new-sample-form" onSubmit={submit}>
        <div className="dialog-heading">
          <div>
            <h2 id="bulk-title">Bulk actions</h2>
            <p>{samples.length} selected · Each sample is saved separately.</p>
          </div>
        </div>
        {result ? (
          <div role="status" className="bulk-summary">
            <strong>
              {result.saved.length} updated · {result.errors.length} failed ·{' '}
              {skipped.length} skipped
            </strong>
            {result.errors.map(({ sample, error }) => (
              <p key={sample.id}>
                {sample.accession} — {errorMessage(error)}
              </p>
            ))}
          </div>
        ) : loadError ? (
          <div role="alert" className="notice error">
            {loadError}
          </div>
        ) : !details ? (
          <p role="status">Checking eligibility…</p>
        ) : !actions.length ? (
          <p className="sample-help">
            No available actions. Assignments require an unassigned sample and
            an active workflow. Moves require a sample in progress.
          </p>
        ) : (
          <>
            <label>
              Action
              <select
                disabled={busy}
                value={choice}
                required
                onChange={(event) => setChoice(event.target.value)}
              >
                <option value="">Choose an action</option>
                {actions.map((item, index) => (
                  <option key={index} value={index}>
                    {item.label} ({item.samples.length})
                  </option>
                ))}
              </select>
            </label>
            {action && (
              <div className="bulk-summary" aria-live="polite">
                <strong>{action.samples.length} eligible</strong>
                <p>
                  {action.samples.map((sample) => sample.accession).join(', ')}
                </p>
                {!!skipped.length && (
                  <>
                    <strong>
                      {skipped.length} skipped ·{' '}
                      {move
                        ? 'Different workflow, version or step'
                        : 'Already assigned'}
                    </strong>
                    <p>
                      {skipped.map((sample) => sample.accession).join(', ')}
                    </p>
                  </>
                )}
              </div>
            )}
            {action && move && !busy && (
              <div key={choice} className="bulk-fields">
                <StepInventory
                  requirements={action.workflow.steps[move.from]}
                  required={!failed}
                  refresh={0}
                />
                <label>
                  {failed
                    ? 'Failure reason for all eligible samples'
                    : 'Shared note (optional)'}
                  <textarea
                    name="note"
                    rows={2}
                    maxLength={500}
                    required={failed}
                    onChange={(event) =>
                      event.target.setCustomValidity(
                        failed && !event.target.value.trim()
                          ? 'Enter a reason.'
                          : '',
                      )
                    }
                  />
                </label>
              </div>
            )}
          </>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => onClose(!!result)}
          >
            {result ? 'Done' : 'Cancel'}
          </button>
          {action && !result && (
            <button className="button primary" disabled={busy} type="submit">
              {busy ? 'Saving…' : `Apply to ${action.samples.length}`}
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}
