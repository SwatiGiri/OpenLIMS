import { ArrowUp, Braces, GitBranch, Play, RotateCcw, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, api, errorMessage } from './api'
import type { Workflow, WorkflowChatMessage, WorkflowTestRun } from './api'
import { StatusBadge } from './Samples'
import { parseWorkflowDiagram, WorkflowDiagram } from './WorkflowDiagram'

const exampleSource = JSON.stringify({
  code: 'sample-record-review',
  name: 'Sample record review',
  description: 'Review sample records and either approve them or return them for correction.',
  statechart: {
    states: {
      review: {
        initial: true,
        transitions: [
          { event: 'request-correction', target: 'correction' },
          { event: 'approve', target: 'approved' },
        ],
      },
      correction: { transitions: [{ event: 'resubmit', target: 'review' }] },
      approved: { final: true },
    },
  },
  steps: {
    review: { label: 'Review', status: 'in-progress' },
    correction: { label: 'Correction', status: 'in-progress' },
    approved: { label: 'Approved', status: 'completed' },
  },
}, null, 2)

export function WorkflowAuthoringDialog({ workflow, onClose, onPublished }: {
  workflow?: Workflow
  onClose: (refresh?: boolean) => void
  onPublished: (workflow: Workflow) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const chatInput = useRef<HTMLTextAreaElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const [message, setMessage] = useState('')
  const [messages, setMessages] = useState<WorkflowChatMessage[]>([])
  const [source, setSource] = useState('')
  const [showSource, setShowSource] = useState(false)
  const [pending, setPending] = useState<'chat' | 'publish' | 'test' | null>(null)
  const [loadingDraft, setLoadingDraft] = useState(!!workflow)
  const [loadError, setLoadError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [stale, setStale] = useState(false)
  const [draftError, setDraftError] = useState('')
  const [publishError, setPublishError] = useState('')
  const [testRun, setTestRun] = useState<WorkflowTestRun | null>(null)
  const [testError, setTestError] = useState('')
  const preview = useMemo(() => parseWorkflowDiagram(source), [source])
  const busy = !!pending || loadingDraft || !!loadError
  const currentStep = testRun?.history.at(-1)

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  useEffect(() => {
    if (!workflow) return
    const controller = new AbortController()
    api.openWorkflowDraft(workflow.id, controller.signal).then((draft) => {
      if (!controller.signal.aborted) setSource(draft.source)
    }).catch((error) => {
      if (controller.signal.aborted) return
      setLoadError(errorMessage(error))
      setStale(error instanceof ApiError && error.status === 409)
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingDraft(false)
    })
    return () => controller.abort()
  }, [workflow, loadAttempt])

  useEffect(() => {
    const history = log.current
    if (history) history.scrollTop = history.scrollHeight
  }, [messages, pending])

  function updateSource(value: string) {
    setSource(value)
    if (!stale) setPublishError('')
    setTestRun(null)
    setTestError('')
  }

  async function runTest(target?: string) {
    if (busy || !source.trim()) return
    const moves = target && testRun ? [...testRun.history.slice(1).map((step) => step.id), target] : []
    setTestError('')
    setPending('test')
    try {
      setTestRun(await api.testWorkflowDraft(source, moves))
    } catch (error) {
      setTestError(errorMessage(error))
    } finally {
      setPending(null)
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const content = message.trim()
    if (busy || !content) return
    const turn: WorkflowChatMessage = { role: 'user', content }
    setDraftError('')
    setPending('chat')
    try {
      const result = await api.chatAboutWorkflow([...messages.slice(-12), turn], source.trim() ? source : null)
      setMessages([...messages, turn, { role: 'assistant', content: result.message }])
      if (result.source !== null) updateSource(result.source)
      setMessage('')
    } catch (error) {
      setDraftError(errorMessage(error))
    } finally {
      setPending(null)
      chatInput.current?.focus()
    }
  }

  async function publish() {
    if (busy || stale || !source.trim()) return
    setPublishError('')
    setPending('publish')
    try {
      const published = await (workflow ? api.publishWorkflowVersion(workflow.id, source) : api.publishWorkflow(source))
      onPublished(published)
    } catch (error) {
      setPublishError(errorMessage(error))
      if (workflow && error instanceof ApiError && error.status === 409) setStale(true)
    } finally {
      setPending(null)
    }
  }

  return (
    <dialog className="workflow-authoring" ref={dialog} aria-labelledby="authoring-title" onCancel={(event) => {
      event.preventDefault()
      if (!pending) onClose(stale)
    }}>
      <div className="workflow-authoring-body">
        <div className="dialog-heading">
          <div>
            <h2 id="authoring-title">{workflow ? 'Edit workflow' : 'New workflow'}</h2>
            {workflow && <p>{workflow.name} · Draft for version {workflow.version + 1}</p>}
          </div>
          <button className="icon-button" type="button" aria-label="Close" disabled={!!pending} onClick={() => onClose(stale)}><X size={21} /></button>
        </div>
        {loadingDraft && <p className="notice" role="status">Opening workflow draft…</p>}
        {loadError && <div className="notice error" role="alert">
          {loadError}
          {!stale && <button className="text-button" type="button" onClick={() => {
            setLoadError('')
            setLoadingDraft(true)
            setLoadAttempt((attempt) => attempt + 1)
          }}>Retry</button>}
        </div>}
        <div className="authoring-workspace">
          <section className="workflow-chat" aria-labelledby="workflow-chat-heading">
            <div className="authoring-pane-heading">
              <Sparkles size={17} aria-hidden="true" />
              <h3 id="workflow-chat-heading">Workflow assistant</h3>
            </div>
            <div className="workflow-transcript" role="log" aria-label="Workflow conversation" ref={log}>
              <p className="workflow-message assistant">
                <span className="sr-only">Assistant. </span>
                {workflow ? 'Describe the changes you want to make to this workflow.' : 'Describe where the workflow starts, where a sample can move next, and how it ends.'}
              </p>
              {messages.map(({ role, content }, index) =>
                <p key={index} className={`workflow-message ${role}`}>
                  <span className="sr-only">{role === 'user' ? 'You. ' : 'Assistant. '}</span>{content}
                </p>,
              )}
              {pending === 'chat' && <>
                <p className="workflow-message user"><span className="sr-only">You. </span>{message.trim()}</p>
                <p className="workflow-thinking" role="status">Assistant is drafting…</p>
              </>}
            </div>
            <form className="workflow-composer" onSubmit={send}>
              {draftError && <p className="notice error" role="alert">{draftError}</p>}
              <label htmlFor="workflow-message" className="sr-only">Message the workflow assistant</label>
              <div className="workflow-input-row">
                <textarea ref={chatInput} id="workflow-message" rows={3} maxLength={4000} value={message}
                  readOnly={busy} onChange={(event) => setMessage(event.target.value)}
                  placeholder={messages.length || source ? 'Ask a question or request a change…' : 'Describe your workflow…'}
                  aria-describedby="draft-privacy"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault()
                      event.currentTarget.form?.requestSubmit()
                    }
                  }}
                />
                <button className="button primary" type="submit" aria-label="Send message" disabled={busy || !message.trim()}>
                  <ArrowUp size={17} aria-hidden="true" />
                </button>
              </div>
              <small id="draft-privacy">OpenRouter receives this chat and the current draft. Leave out patient and sample identifiers.</small>
            </form>
          </section>
          <section className="workflow-preview" aria-labelledby="workflow-preview-heading">
            <div className="authoring-pane-heading">
              <GitBranch size={17} aria-hidden="true" />
              <h3 id="workflow-preview-heading">State diagram</h3>
              <div className="workflow-preview-actions">
                <button type="button" className="button secondary" disabled={busy || !source.trim()} onClick={() => void runTest()}>
                  {testRun ? <RotateCcw size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                  {testRun ? 'Reset test' : 'Test workflow'}
                </button>
                <button type="button" className="button secondary" aria-expanded={showSource}
                  aria-controls="workflow-json-editor" onClick={() => setShowSource(!showSource)}>
                  <Braces size={15} aria-hidden="true" />
                  {showSource ? 'Hide JSON' : 'Edit JSON'}
                </button>
              </div>
            </div>
            {preview ? <>
              {preview.name && <p className="workflow-preview-name">{preview.name}</p>}
              <WorkflowDiagram definition={preview.definition} activeStep={currentStep?.id} />
            </> : <div className="workflow-preview-empty">
              <GitBranch size={36} aria-hidden="true" />
              <p>{source.trim() ? 'Check the JSON to preview the diagram.' : 'The workflow will appear here as you draft it.'}</p>
            </div>}
            {(testRun || pending === 'test' || testError) && <section className="workflow-test" aria-label="Workflow test">
              <div className="workflow-test-heading">
                <h4>Simulated sample</h4>
                {currentStep && <StatusBadge status={currentStep.status} />}
              </div>
              <p className="workflow-test-help">Test the state transitions. Inventory and failure notes are checked on actual sample runs.</p>
              {testError && <p className="notice error" role="alert">{testError}</p>}
              {pending === 'test' && <p className="workflow-test-help" role="status">Running test…</p>}
              {testRun && currentStep && <>
                <p className="workflow-test-current" role="status">Current state <strong>{currentStep.label}</strong></p>
                <ol className="workflow-test-path" aria-label="Test path">
                  {testRun.history.map((step, index) => <li key={index}>{step.label}</li>)}
                </ol>
                {testRun.available.length > 0 && <div className="workflow-test-moves" role="group" aria-label="Allowed next states">
                  {testRun.available.map((step) => <button key={step.id} className="button secondary" type="button"
                    disabled={busy} onClick={() => void runTest(step.id)}>{step.label}</button>)}
                </div>}
              </>}
            </section>}
            <div className="authoring-form" id="workflow-json-editor" hidden={!showSource}>
              <label>State machine JSON
                <textarea ref={editor} className="workflow-source" rows={10} maxLength={128000}
                  spellCheck={false} autoCapitalize="off" wrap="off" value={source} readOnly={busy}
                  onChange={(event) => updateSource(event.target.value)} />
              </label>
              {!workflow && !source.trim() && <button className="text-button" type="button" disabled={busy} onClick={() => {
                updateSource(exampleSource)
                editor.current?.focus()
              }}>Use example JSON</button>}
            </div>
          </section>
        </div>
        {publishError && <p className="notice error" role="alert">{publishError}</p>}
        <div className="dialog-actions">
          <button className="button secondary" type="button" disabled={!!pending} onClick={() => onClose(stale)}>{stale ? 'Close and reload workflows' : 'Cancel'}</button>
          <button className="button primary" type="button" disabled={busy || stale || !source.trim()} onClick={publish}>
            {pending === 'publish' ? 'Publishing…' : workflow ? 'Publish version ' + (workflow.version + 1) : 'Publish workflow'}
          </button>
        </div>
      </div>
    </dialog>
  )
}
