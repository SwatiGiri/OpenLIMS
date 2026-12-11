import { Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api, errorMessage } from './api'
import type { Workflow } from './api'

const exampleSource = JSON.stringify({
  code: 'sample-record-review',
  name: 'Sample record review',
  description: 'Review sample records and either approve them or return them for correction.',
  initial_step: 'review',
  states: [
    { id: 'review', label: 'Review', status: 'in-progress', next: ['correction', 'approved'], reagent_type: null, instrument_type: null },
    { id: 'correction', label: 'Correction', status: 'in-progress', next: ['review'], reagent_type: null, instrument_type: null },
    { id: 'approved', label: 'Approved', status: 'completed', next: [], reagent_type: null, instrument_type: null },
  ],
}, null, 2)

export function WorkflowAuthoringDialog({ onClose, onPublished }: {
  onClose: () => void
  onPublished: (workflow: Workflow) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const [description, setDescription] = useState('')
  const [source, setSource] = useState('')
  const [pending, setPending] = useState<'draft' | 'publish' | null>(null)
  const [draftError, setDraftError] = useState('')
  const [publishError, setPublishError] = useState('')

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  function loadSource(value: string) {
    setSource(value)
    setPublishError('')
    requestAnimationFrame(() => {
      const field = editor.current
      if (!field) return
      field.focus()
      field.setSelectionRange(0, 0)
      field.scrollTop = 0
      field.scrollLeft = 0
    })
  }

  async function draft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !description.trim()) return
    setDraftError('')
    setPending('draft')
    try {
      const result = await api.draftWorkflow(description.trim())
      loadSource(result.source)
    } catch (error) {
      setDraftError(errorMessage(error))
    } finally {
      setPending(null)
    }
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !source.trim()) return
    setPublishError('')
    setPending('publish')
    try {
      onPublished(await api.publishWorkflow(source))
    } catch (error) {
      setPublishError(errorMessage(error))
    } finally {
      setPending(null)
    }
  }

  return (
    <dialog className="workflow-authoring" ref={dialog} aria-labelledby="authoring-title" onCancel={(event) => {
      event.preventDefault()
      if (!pending) onClose()
    }}>
      <div className="workflow-authoring-body">
        <div className="dialog-heading">
          <div><h2 id="authoring-title">New workflow</h2>
            <p>Draft a state machine with AI or enter the JSON directly.</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close" disabled={!!pending} onClick={onClose}><X size={21} /></button>
        </div>
        <form className="authoring-form" onSubmit={draft}>
          <label>Workflow description
            <textarea rows={4} required maxLength={4000} value={description} readOnly={!!pending}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Sample records start in review. Send them back for correction or approve them. Corrected records return to review."
              aria-describedby="draft-privacy" />
            <small id="draft-privacy">OpenRouter receives this description. Use generic states and transitions. Leave out patient and sample identifiers.</small>
          </label>
          {draftError && <p className="notice error" role="alert">{draftError}</p>}
          <div className="authoring-actions">
            <button className="button secondary" type="submit" disabled={!!pending || !description.trim()}>
              <Sparkles size={16} aria-hidden="true" />
              {pending === 'draft' ? 'Generating…' : source.trim() ? 'Replace JSON with AI draft' : 'Generate JSON draft'}
            </button>
          </div>
        </form>
        <form className="authoring-form" onSubmit={publish}>
          <label>State machine JSON
            <textarea ref={editor} className="workflow-source" rows={12} required maxLength={128000}
              spellCheck={false} autoCapitalize="off" wrap="off" value={source} readOnly={!!pending}
              onChange={(event) => {
                setSource(event.target.value)
                setPublishError('')
              }} aria-describedby="source-help" />
            <small id="source-help">Review the initial state, allowed transitions, and outcomes before publishing.</small>
          </label>
          {!source.trim() && <div className="authoring-actions">
            <button className="text-button" type="button" disabled={!!pending} onClick={() => loadSource(exampleSource)}>Use example JSON</button>
          </div>}
          {publishError && <p className="notice error" role="alert">{publishError}</p>}
          <div className="dialog-actions">
            <button className="button secondary" type="button" disabled={!!pending} onClick={onClose}>Cancel</button>
            <button className="button primary" type="submit" disabled={!!pending || !source.trim()}>
              {pending === 'publish' ? 'Publishing…' : 'Publish workflow'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
