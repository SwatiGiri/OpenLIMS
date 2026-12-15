import type { SearchTarget } from './search'
import { GitBranch, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, api, errorMessage, latestWorkflows } from './api'
import type { StepRequirements, Workflow } from './api'
import { StatusBadge } from './Samples'
import { WorkflowAuthoringDialog } from './WorkflowAuthoring'
import { WorkflowDiagram } from './WorkflowDiagram'

export function WorkflowCatalog({ initialEdit, target, workflows, canEdit, onPublished, onAvailabilityChanged, onRefresh }: {
  initialEdit?: Workflow
  target?: SearchTarget
  workflows: Workflow[]
  canEdit: boolean
  onPublished: (workflow: Workflow) => void
  onAvailabilityChanged: (workflow: Workflow) => void
  onRefresh: () => void
}) {
  const [editing, setEditing] = useState<Workflow | null>(null)
  const [authoring, setAuthoring] = useState<{ base?: Workflow } | null>(canEdit && initialEdit ? { base: initialEdit } : null)
  const [feedback, setFeedback] = useState('')
  const [availabilityError, setAvailabilityError] = useState('')
  const [availabilityPending, setAvailabilityPending] = useState<number | null>(null)
  const [viewingDiagram, setViewingDiagram] = useState<number | null>(null)
  const latest = new Set(latestWorkflows(workflows).map((workflow) => workflow.id))

  function published(workflow: Workflow) {
    setEditing(null)
    setAuthoring(null)
    setFeedback('Published ' + workflow.name + ' version ' + workflow.version + '.')
    onPublished(workflow)
  }

  async function changeAvailability(workflow: Workflow) {
    setAvailabilityPending(workflow.id)
    setAvailabilityError('')
    setFeedback('')
    try {
      const updated = await api.setWorkflowAvailability(workflow.id, !workflow.active)
      onAvailabilityChanged(updated)
      setFeedback(updated.active ? updated.name + ' is available for new assignments.' : updated.name + ' is inactive.')
    } catch (error) {
      setAvailabilityError(errorMessage(error))
    } finally {
      setAvailabilityPending(null)
    }
  }

  return (
    <div className="catalog">
      {canEdit && <div className="catalog-actions">
        <button className="button primary" type="button" onClick={() => {
          setFeedback('')
          setAuthoring({})
        }}><Plus size={17} aria-hidden="true" />New workflow</button>
      </div>}
      {feedback && <p className="notice success" role="status">{feedback}</p>}
      {availabilityError && <p className="notice error" role="alert">{availabilityError}
        <button type="button" className="text-button" onClick={onRefresh}>Reload workflows</button>
      </p>}
      {workflows.length === 0 && <div className="panel empty">No workflow definitions available.</div>}
      {workflows.map((workflow) => {
        const stepIds = Object.keys(workflow.steps).sort((left, right) => {
          const a = workflow.steps[left]
          const b = workflow.steps[right]
          if (left === workflow.initial_step) return -1
          if (right === workflow.initial_step) return 1
          return ['in-progress', 'completed', 'failed'].indexOf(a.status)
            - ['in-progress', 'completed', 'failed'].indexOf(b.status)
        })
        const canEditWorkflow = canEdit && latest.has(workflow.id)
        const canEditRequirements = canEditWorkflow && stepIds.some((id) =>
          workflow.steps[id].status === 'in-progress' && workflow.steps[id].next.length > 0,
        )
        return (
          <section {...target?.('workflow', workflow.id)} className="panel workflow-card" key={workflow.id}>
            <div className="record-heading workflow-heading">
              <div className="record-identity">
                <span className="record-icon"><GitBranch size={22} aria-hidden="true" /></span>
                <div><div className="record-label">Version {workflow.version}</div><h2>{workflow.name}</h2>
                  {!workflow.active && <span className="status status-unassigned">Inactive</span>}
                </div>
              </div>
              <div className="workflow-card-actions">
                <button className="button secondary" type="button" aria-expanded={viewingDiagram === workflow.id}
                  onClick={() => setViewingDiagram(viewingDiagram === workflow.id ? null : workflow.id)}>
                  {viewingDiagram === workflow.id ? 'Hide diagram' : 'View diagram'}
                </button>
                {canEditWorkflow && <button className="button secondary" type="button" onClick={() => {
                  setFeedback('')
                  setAuthoring({ base: workflow })
                }}>Edit workflow</button>}
                {canEditRequirements && <button className="button secondary" type="button" onClick={() => {
                  setFeedback('')
                  setEditing(workflow)
                }}>Edit requirements</button>}
                {canEditWorkflow && <button className="button secondary" type="button" disabled={availabilityPending !== null}
                  onClick={() => void changeAvailability(workflow)}>
                  {availabilityPending === workflow.id ? 'Saving…' : workflow.active ? 'Deactivate' : 'Reactivate'}
                </button>}
              </div>
            </div>
            <p className="workflow-description">{workflow.description}</p>
            {viewingDiagram === workflow.id && <div className="catalog-statechart"><WorkflowDiagram definition={workflow} /></div>}
            <ul className="definition-steps">
              {stepIds.map((id) => {
                const step = workflow.steps[id]
                return <li key={id}>
                  <div><strong>{step.label}</strong>
                    <small>{step.next.length ? 'Next → ' + step.next.map((next) => workflow.steps[next].label).join(' or ') : 'End of workflow'}</small>
                    {step.reagent_type && <small>Reagent type · {step.reagent_type}</small>}
                    {step.instrument_type && <small>Instrument type · {step.instrument_type}</small>}
                  </div>
                  <StatusBadge status={step.status} />
                </li>
              })}
            </ul>
          </section>
        )
      })}
      {authoring && <WorkflowAuthoringDialog workflow={authoring.base} onClose={(refresh) => {
        setAuthoring(null)
        if (refresh) onRefresh()
      }} onPublished={published} />}
      {editing && <RequirementsDialog workflow={editing} onClose={() => setEditing(null)} onPublished={published} onRefresh={() => {
        setEditing(null)
        onRefresh()
      }} />}
    </div>
  )
}

function RequirementsDialog({ workflow, onClose, onPublished, onRefresh }: {
  workflow: Workflow
  onClose: () => void
  onPublished: (workflow: Workflow) => void
  onRefresh: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [reagentTypes, setReagentTypes] = useState<string[]>([])
  const [instrumentTypes, setInstrumentTypes] = useState<string[]>([])
  const editableSteps = Object.entries(workflow.steps)
    .filter(([, step]) => step.status === 'in-progress' && step.next.length > 0)
    .sort(([id], [other]) => Number(other === workflow.initial_step) - Number(id === workflow.initial_step))

  useEffect(() => {
    dialog.current?.showModal()
    const controller = new AbortController()
    api.reagents(controller.signal).then((lots) => {
      if (!controller.signal.aborted) setReagentTypes([...new Set(lots.map((lot) => lot.reagent_type))].sort())
    }).catch(() => {})
    api.instruments(controller.signal).then((instruments) => {
      if (!controller.signal.aborted) setInstrumentTypes([...new Set(instruments.map((instrument) => instrument.instrument_type))].sort())
    }).catch(() => {})
    return () => controller.abort()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const type = (key: string) => String(data.get(key) ?? '').trim() || null
    const steps: Record<string, StepRequirements> = Object.fromEntries(editableSteps.map(([id]) => [
      id, { reagent_type: type(id + '-reagent'), instrument_type: type(id + '-instrument') },
    ]))
    setError('')
    setSaving(true)
    try {
      onPublished(await api.publishRequirements(workflow.id, steps))
    } catch (error) {
      setError(errorMessage(error))
      setStale(error instanceof ApiError && error.status === 409)
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="requirements-title" onCancel={(event) => {
      event.preventDefault()
      if (!saving) onClose()
    }}>
      <form className="new-sample-form" onSubmit={submit}>
        <div className="dialog-heading">
          <div><h2 id="requirements-title">Edit step requirements</h2>
            <p>Choose an inventory type or enter a new one. Leave a field blank if the step doesn’t use it.</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close" disabled={saving} onClick={onClose}><X size={21} /></button>
        </div>
        {error && <div className="notice error" role="alert">{error}
          {stale && <button className="text-button" type="button" onClick={onRefresh}>Reload workflows</button>}
        </div>}
        <datalist id="workflow-reagent-types">{reagentTypes.map((type) => <option key={type} value={type} />)}</datalist>
        <datalist id="workflow-instrument-types">{instrumentTypes.map((type) => <option key={type} value={type} />)}</datalist>
        {editableSteps.map(([id, step]) => <fieldset key={id} className="requirements-fields">
          <legend>{step.label}</legend>
          <div className="form-grid">
            <label>Reagent type<input name={id + '-reagent'} list="workflow-reagent-types" maxLength={100} defaultValue={step.reagent_type ?? ''} /></label>
            <label>Instrument type<input name={id + '-instrument'} list="workflow-instrument-types" maxLength={100} defaultValue={step.instrument_type ?? ''} /></label>
          </div>
        </fieldset>)}
        <div className="dialog-actions">
          <button className="button secondary" type="button" disabled={saving} onClick={onClose}>Cancel</button>
          <button className="button primary" type="submit" disabled={saving || stale}>
            {saving ? 'Publishing…' : 'Publish version ' + (workflow.version + 1)}
          </button>
        </div>
      </form>
    </dialog>
  )
}
