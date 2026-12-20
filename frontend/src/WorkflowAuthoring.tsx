import {
  ArrowUp,
  Braces,
  GitBranch,
  Play,
  RotateCcw,
  MessageSquare,
  ArrowLeft,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, api, errorMessage } from './api'
import type { Workflow, WorkflowChatMessage, WorkflowTestRun } from './api'
import { useNavigationGuard } from './navigationGuard'
import { Button } from './system/ui/button'
import { Badge } from './system/ui/badge'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from './system/ui/dialog'
import { StatusBadge } from './SamplesFields'
import { parseWorkflowDiagram, WorkflowDiagram } from './WorkflowDiagram'

const exampleSource = JSON.stringify(
  {
    code: 'sample-record-review',
    name: 'Sample record review',
    description:
      'Review sample records and either approve them or return them for correction.',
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
  },
  null,
  2,
)

export function useWorkflowDraftGuard(
  dirty: boolean,
  saving: boolean,
  message: string,
) {
  const published = useRef(false)
  useNavigationGuard(
    () => !published.current && saving,
    () => (!published.current && dirty ? message : undefined),
  )
  return published
}

export function WorkflowAuthoring({
  superseded = false,
  workflow,
  onClose,
  onPublished,
}: {
  superseded?: boolean
  workflow?: Workflow
  onClose: (refresh?: boolean) => void
  onPublished: (workflow: Workflow) => void
}) {
  const original = useRef('')
  const [confirming, confirm] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const chatInput = useRef<HTMLTextAreaElement>(null)
  const [message, setMessage] = useState('')
  const [messages, setMessages] = useState<WorkflowChatMessage[]>([])
  const [source, setSource] = useState('')
  const [showSource, setShowSource] = useState(false)
  const [pending, setPending] = useState<'chat' | 'publish' | 'test' | null>(
    null,
  )
  const [loadingDraft, setLoadingDraft] = useState(!!workflow)
  const [loadError, setLoadError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [conflict, setStale] = useState(false)
  const stale = superseded || conflict
  const [draftError, setDraftError] = useState('')
  const [publishError, setPublishError] = useState('')
  const [testRun, setTestRun] = useState<WorkflowTestRun | null>(null)
  const [testError, setTestError] = useState('')
  const preview = useMemo(() => parseWorkflowDiagram(source), [source])
  const busy = !!pending || loadingDraft || !!loadError
  const currentStep = testRun?.history.at(-1)

  const dirty = source !== original.current || !!message || messages.length > 0
  const published = useWorkflowDraftGuard(
    dirty,
    pending === 'publish',
    'Discard this workflow draft and conversation?',
  )

  useEffect(() => {
    if (!workflow) return
    const controller = new AbortController()
    api
      .openWorkflowDraft(workflow.id, controller.signal)
      .then((draft) => {
        if (controller.signal.aborted) return
        original.current = draft.source
        setSource(draft.source)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        setLoadError(errorMessage(error))
        setStale(error instanceof ApiError && error.status === 409)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingDraft(false)
      })
    return () => controller.abort()
  }, [workflow?.id, loadAttempt])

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
    const moves =
      target && testRun
        ? [...testRun.history.slice(1).map((step) => step.id), target]
        : []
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
      const result = await api.chatAboutWorkflow(
        [...messages.slice(-12), turn],
        source.trim() ? source : null,
      )
      setMessages([
        ...messages,
        turn,
        { role: 'assistant', content: result.message },
      ])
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
    confirm(false)
    setPending('publish')
    try {
      const saved = await (workflow
        ? api.publishWorkflowVersion(workflow.id, source)
        : api.publishWorkflow(source))
      published.current = true
      onPublished(saved)
    } catch (error) {
      setPublishError(errorMessage(error))
      if (workflow && error instanceof ApiError && error.status === 409)
        setStale(true)
    } finally {
      setPending(null)
    }
  }

  return (
    <>
      <Button
        variant="link"
        className="px-0 max-w-full"
        disabled={pending === 'publish'}
        onClick={() => onClose(stale)}
      >
        <ArrowLeft />
        <span className="truncate">{workflow?.name ?? 'Workflows'}</span>
      </Button>
      <div className="flex flex-wrap gap-3 items-center">
        <h1 className="text-[26px] font-semibold tracking-tight">
          {workflow ? 'Edit workflow' : 'New workflow'}
        </h1>
        <Badge variant="secondary">
          Draft · v{(workflow?.version ?? 0) + 1}
        </Badge>
        <div className="sm:ml-auto flex gap-2 flex-wrap">
          <Button
            variant="outline"
            disabled={!!pending}
            onClick={() => onClose(stale)}
          >
            {stale ? 'Close and reload workflows' : 'Cancel'}
          </Button>
          <Button
            disabled={busy || stale || !source.trim()}
            onClick={() => confirm(true)}
          >
            {pending === 'publish'
              ? 'Publishing…'
              : workflow
                ? 'Publish version ' + (workflow.version + 1)
                : 'Publish workflow'}
          </Button>
        </div>
      </div>
      {superseded && !loadError && !publishError && !published.current && (
        <p role="alert" className="text-destructive">
          A newer version has been published. Copy your changes before closing
          this draft.
        </p>
      )}
      {publishError && (
        <p role="alert" className="text-destructive">
          {publishError}
        </p>
      )}
      {loadingDraft && <p role="status">Opening workflow draft…</p>}
      {loadError && (
        <div role="alert" className="text-destructive">
          {loadError}{' '}
          {!stale && (
            <Button
              variant="link"
              onClick={() => {
                setLoadError('')
                setLoadingDraft(true)
                setLoadAttempt((a) => a + 1)
              }}
            >
              Retry
            </Button>
          )}
        </div>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(300px,0.7fr)_minmax(0,1.3fr)]">
        <section
          aria-labelledby="workflow-chat-heading"
          className="border rounded-xl overflow-hidden min-w-0"
        >
          <h2
            id="workflow-chat-heading"
            className="flex items-center gap-2 border-b px-4 py-4 font-medium"
          >
            <MessageSquare className="size-4" />
            Workflow assistant
          </h2>
          <div
            className="p-4 flex flex-col items-start gap-4 h-[28vh] lg:h-[40vh] overflow-y-auto"
            role="log"
            aria-label="Workflow conversation"
            ref={log}
          >
            <p className="text-muted-foreground leading-relaxed">
              {workflow
                ? 'Describe the changes you want to make. The diagram updates with each revised draft.'
                : 'Describe the starting step, allowed transitions and possible outcomes. You can also start with an example or edit JSON directly.'}
            </p>
            {messages.map(({ role, content }, i) => (
              <p
                key={i}
                className={
                  'whitespace-pre-wrap break-words max-w-full ' +
                  (role === 'user'
                    ? 'self-end bg-muted rounded-xl p-3'
                    : 'leading-relaxed')
                }
              >
                <span className="sr-only">
                  {role === 'user' ? 'You. ' : 'Assistant. '}
                </span>
                {content}
              </p>
            ))}
            {pending === 'chat' && (
              <p role="status" className="text-muted-foreground">
                Drafting…
              </p>
            )}
          </div>
          <form className="border-t p-4 space-y-3" onSubmit={send}>
            {draftError && (
              <p className="text-destructive break-words" role="alert">
                {draftError}
              </p>
            )}
            <div className="flex items-end gap-2 border rounded-lg p-2 focus-within:ring-2 focus-within:ring-ring">
              <textarea
                className="flex-1 resize-y p-1 text-sm outline-none min-w-0"
                aria-label="Message the workflow assistant"
                ref={chatInput}
                rows={3}
                maxLength={4000}
                value={message}
                readOnly={busy}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={
                  messages.length || source
                    ? 'Ask a question or request a change…'
                    : 'Describe your workflow…'
                }
                aria-describedby="draft-privacy"
                onKeyDown={(event) => {
                  if (
                    event.key === 'Enter' &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                  }
                }}
              />
              <Button
                size="icon"
                type="submit"
                aria-label="Send message"
                disabled={busy || !message.trim()}
              >
                <ArrowUp />
              </Button>
            </div>
            <p id="draft-privacy" className="text-xs text-muted-foreground">
              OpenRouter receives this chat and the current draft. Leave out
              patient and sample identifiers.
            </p>
          </form>
        </section>
        <section
          className="rounded-xl border min-w-0 overflow-hidden"
          aria-labelledby="diagram-heading"
        >
          <div className="flex flex-wrap gap-2 p-3 items-center border-b">
            <h2
              className="font-medium flex items-center gap-2 mr-auto"
              id="diagram-heading"
            >
              <GitBranch className="size-4" />
              State diagram
            </h2>
            <Button
              variant="outline"
              disabled={busy || !source.trim()}
              onClick={() => void runTest()}
            >
              {testRun ? <RotateCcw /> : <Play />}
              {testRun ? 'Reset test' : 'Test workflow'}
            </Button>
            <Button
              variant="outline"
              aria-expanded={showSource}
              aria-controls="workflow-json-editor"
              onClick={() => setShowSource(!showSource)}
            >
              <Braces />
              {showSource ? 'Hide JSON' : 'Edit JSON'}
            </Button>
          </div>
          {preview ? (
            <>
              <h3 className="px-4 py-3 font-medium break-words">
                {preview.name}
              </h3>
              <WorkflowDiagram
                definition={preview.definition}
                activeStep={currentStep?.id}
              />
            </>
          ) : (
            <div className="bg-muted/40 flex flex-col items-center justify-center gap-3 p-5 text-center text-muted-foreground min-h-60 lg:min-h-[40vh]">
              <GitBranch className="size-7" />
              <p>
                {source.trim()
                  ? 'Check the JSON to preview the diagram.'
                  : 'Your diagram will appear here.'}
              </p>
              {!workflow && !source.trim() && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    updateSource(exampleSource)
                    setShowSource(true)
                  }}
                >
                  Use example JSON
                </Button>
              )}
            </div>
          )}
          {(testRun || pending === 'test' || testError) && (
            <section
              aria-label="Workflow test"
              className="p-4 border-t space-y-3"
            >
              <h3 className="flex items-center gap-2 font-medium">
                Simulated sample{' '}
                {currentStep && <StatusBadge status={currentStep.status} />}
              </h3>
              <p className="text-xs text-muted-foreground">
                Test the transitions here. Inventory and failure notes are
                checked on actual sample runs.
              </p>
              {testError && (
                <p className="text-destructive break-words" role="alert">
                  {testError}
                </p>
              )}
              {pending === 'test' && <p role="status">Running test…</p>}
              {testRun && currentStep && (
                <>
                  <p role="status">
                    Current state <strong>{currentStep.label}</strong>
                  </p>
                  <ol
                    className="flex flex-wrap text-muted-foreground text-xs gap-2"
                    aria-label="Test path"
                  >
                    {testRun.history.map((step, i) => (
                      <li key={i} className="break-words max-w-full">
                        {i ? '→ ' : ''}
                        {step.label}
                      </li>
                    ))}
                  </ol>
                  {testRun.available.length > 0 && (
                    <div
                      className="flex gap-2 flex-wrap"
                      role="group"
                      aria-label="Allowed next states"
                    >
                      {testRun.available.map((step) => (
                        <Button
                          variant="outline"
                          className="whitespace-normal h-auto break-all"
                          key={step.id}
                          disabled={busy}
                          onClick={() => void runTest(step.id)}
                        >
                          {step.label}
                        </Button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </section>
          )}
          {showSource && (
            <div className="p-4 border-t" id="workflow-json-editor">
              <label className="text-sm font-medium">
                State machine JSON
                <textarea
                  className="mt-2 p-3 border rounded-lg font-mono text-xs leading-5 w-full min-h-56 resize-y"
                  spellCheck={false}
                  autoCapitalize="off"
                  maxLength={128000}
                  wrap="off"
                  value={source}
                  readOnly={busy}
                  onChange={(e) => updateSource(e.target.value)}
                />
              </label>
            </div>
          )}
        </section>
      </div>
      <Dialog open={confirming} onOpenChange={confirm}>
        <DialogContent>
          <DialogTitle className="break-words pr-5">
            Publish {preview?.name || 'workflow'}?
          </DialogTitle>
          <DialogDescription>
            {workflow
              ? 'This creates version ' +
                (workflow.version + 1) +
                '. Samples already assigned keep their original version.'
              : 'This creates version 1 and makes the workflow available for assignment.'}
          </DialogDescription>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button disabled={busy || stale} onClick={publish}>
              Confirm publication
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
