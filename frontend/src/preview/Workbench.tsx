import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  GitBranch,
  History,
  Microscope,
  ScanBarcode,
  TriangleAlert,
  X,
} from 'lucide-react'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogClose,
} from '../components/ui/dialog'
import { date, statuses, workflows, type RecordRow } from './model'
import './workbench.css'

const tasks = [
  {
    label: 'Assign workflow',
    step: '—',
    icon: GitBranch,
    help: 'Select the workflow this sample should follow.',
  },
  {
    label: 'Intake check',
    step: 'Intake check',
    icon: Microscope,
    help: 'Check the label and container against the receipt before sending this sample for review.',
  },
  {
    label: 'Review',
    step: 'Review',
    icon: ClipboardCheck,
    help: 'Review the sample details and activity before recording the outcome.',
  },
  {
    label: 'Failed',
    step: 'Failed',
    icon: TriangleAlert,
    help: 'This record is closed. See the recorded reason and activity below.',
  },
]
type BenchProps = {
  data: RecordRow[]
  admin: boolean
  register: (id: string) => void
  update: (r: RecordRow) => void
  showAll: () => void
  startId: string
}
export function Workbench({
  data,
  admin,
  register,
  update,
  showAll,
  startId,
}: BenchProps) {
  const [task, setTask] = useState(admin ? 3 : startId ? 0 : 1)
  const [query, search] = useState(startId)
  const [picked, pick] = useState(startId)
  const [showDetail, expand] = useState(!!startId)
  const [changedId, changed] = useState('')
  const [receipt, finish] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const detail = useRef<HTMLDivElement>(null)
  const term = query.trim().toLowerCase()
  const rows = data.filter((r) =>
    term ? r.id.toLowerCase().includes(term) : r.step === tasks[task].step,
  )
  const record =
    rows.find((r) => r.id === picked) ??
    rows.find((r) => r.id.toLowerCase() === term) ??
    rows[0]
  function reset() {
    pick('')
    expand(false)
    finish('')
    list.current?.scrollTo(0, 0)
  }
  function choose(id: string) {
    pick(id)
    expand(true)
    finish('')
    requestAnimationFrame(() => {
      detail.current?.focus({ preventScroll: true })
      if (window.matchMedia('(max-width:790px)').matches)
        detail.current?.scrollIntoView({ block: 'start' })
    })
  }
  function nextTask(i: number) {
    reset()
    setTask(i)
    search('')
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k' &&
        !document.querySelector('[role=dialog]')
      ) {
        e.preventDefault()
        input.current?.select()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  return (
    <section className="bench">
      <form
        className="scan"
        onSubmit={(e) => {
          e.preventDefault()
          if (term && record) choose(record.id)
        }}
      >
        <ScanBarcode />
        <Input
          aria-label="Find sample by ID"
          placeholder="Scan or type a sample ID"
          ref={input}
          value={query}
          onChange={(e) => {
            reset()
            search(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              reset()
              search('')
            }
          }}
        />
        {query ? (
          <button
            aria-label="Clear search"
            type="button"
            onClick={() => {
              reset()
              search('')
              input.current?.focus()
            }}
          >
            <X />
          </button>
        ) : (
          <kbd>⌘ / Ctrl K</kbd>
        )}
      </form>
      <div className="taskbar">
        {tasks.map(({ label, step, icon: Icon }, i) => (
          <button
            key={step}
            aria-pressed={!term && task === i}
            onClick={() => nextTask(i)}
          >
            <Icon />
            {admin && i === 0 ? 'Unassigned' : label}
            <b>{data.filter((r) => r.step === step).length}</b>
          </button>
        ))}
      </div>
      {receipt ? (
        <div className="panel savedResult" role="status">
          <Check />
          <h2>{receipt}</h2>
          <p>Saved in this preview. Reloading resets the demo.</p>
          <Button
            variant="outline"
            onClick={() => {
              search(changedId)
              choose(changedId)
            }}
          >
            View updated record
          </Button>
          <Button
            onClick={() => {
              if (term) nextTask(task)
              else if (record) choose(record.id)
              else reset()
            }}
          >
            {term
              ? 'Return to queue'
              : record
                ? 'Open next sample'
                : 'Back to queue'}
            <ArrowRight />
          </Button>
        </div>
      ) : !record ? (
        <div className="panel savedResult">
          <h2>{term ? 'No sample matches this ID' : 'This queue is empty'}</h2>
          <p>
            {term
              ? 'Check the ID or try a different search.'
              : 'Choose another task to continue.'}
          </p>
          {term && !admin && (
            <Button onClick={() => register(query.trim())}>
              Register {query.trim()}
            </Button>
          )}
          <Button variant="outline" onClick={showAll}>
            All samples
          </Button>
        </div>
      ) : (
        <div className="benchGrid" data-detail={showDetail}>
          <section className="panel inbox">
            <div className="inboxTitle">
              <b>{term ? 'Search results' : tasks[task].label}</b>
              <span aria-live="polite">
                {rows.length} {rows.length === 1 ? 'sample' : 'samples'}
              </span>
            </div>
            <div className="inboxRows" ref={list}>
              {rows.map((r) => (
                <button
                  key={r.id}
                  aria-current={record.id === r.id}
                  onClick={() => choose(r.id)}
                >
                  <span>
                    <b>{r.id}</b>
                    <small>
                      {r.type} · {r.workflow === '—' ? r.container : r.workflow}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </div>
            <button className="allLink" onClick={showAll}>
              View all samples <ArrowRight />
            </button>
          </section>
          <div className="panel detail" ref={detail} tabIndex={-1}>
            <button
              className="backList"
              onClick={() => {
                expand(false)
                requestAnimationFrame(() =>
                  list.current
                    ?.querySelector<HTMLButtonElement>('[aria-current=true]')
                    ?.focus(),
                )
              }}
            >
              <ArrowLeft />
              Back to list
            </button>
            <RecordPanel
              key={record.id}
              r={record}
              admin={admin}
              save={(r) => {
                changed(r.id)
                update(r)
                finish(r.id + ' · ' + r.step)
              }}
            />
          </div>
        </div>
      )}
    </section>
  )
}

export function RecordPanel({
  r,
  admin,
  save,
}: {
  r: RecordRow
  admin: boolean
  save: (r: RecordRow) => void
}) {
  const [workflow, setWorkflow] = useState('')
  const [confirm, review] = useState('')
  const [reason, explain] = useState('')
  const current = tasks.findIndex((t) => t.step === r.step)
  const failed = r.status === 'Failed'
  const closed = failed || r.status === 'Completed'
  const next = ['Assign workflow', 'Send for review', 'Mark completed'][current]
  const nextStep = ['Intake check', 'Review', 'Completed'][current]
  const destination = confirm === 'Mark failed' ? 'Failed' : nextStep
  const path = [
    'Received',
    'Intake check',
    'Review',
    failed ? 'Failed' : 'Completed',
  ]
  if (failed && r.failedAt === 'Intake check') path.splice(2, 1)
  const at = closed ? path.length - 1 : current
  function apply() {
    const status =
      destination === 'Failed' || destination === 'Completed'
        ? destination
        : 'In progress'
    save({
      ...r,
      workflow: workflow || r.workflow,
      step: destination,
      status,
      ...(status === 'Failed'
        ? { reason: reason.trim(), failedAt: r.step }
        : {}),
      events: [
        ...(r.events ?? []),
        {
          label:
            destination === 'Intake check'
              ? workflow + ' assigned'
              : destination,
          time: Date.now(),
        },
      ],
    })
  }
  return (
    <>
      <div className="recordTitle">
        <h2>{r.id}</h2>
        <span className={'badge st' + statuses.indexOf(r.status)}>
          {r.status}
        </span>
      </div>
      <div className="facts">
        {[
          ['Sample type', r.type],
          ['Container', r.container],
          ['Workflow', current === 0 ? 'Unassigned' : r.workflow + ' · v1'],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            {v}
          </div>
        ))}
      </div>
      <ol className="path" aria-label="Sample progress">
        {path.map((step, i) => (
          <li
            key={step}
            aria-current={i === at ? 'step' : undefined}
            className={i <= at ? 'reached' : ''}
          >
            <span>{i < at || closed ? <Check /> : i + 1}</span>
            {step}
          </li>
        ))}
      </ol>
      {failed ? (
        <section className="actionNote problem">
          <h3>
            <TriangleAlert />
            Failed during {r.failedAt?.toLowerCase()}
          </h3>
          <p>{r.reason}</p>
        </section>
      ) : closed ? (
        <section className="actionNote">
          <h3>
            <Check />
            Review complete
          </h3>
          <p>This sample is closed.</p>
        </section>
      ) : (
        <section className="actionNote">
          <h3>
            {current === 0
              ? admin
                ? 'Waiting for assignment'
                : 'Choose a workflow'
              : r.step}
          </h3>
          {admin ? (
            <p>
              Only lab users can change this sample. Your access is read-only.
            </p>
          ) : (
            <>
              <p>{tasks[current].help}</p>
              {current === 0 && (
                <select
                  aria-label="Workflow"
                  value={workflow}
                  onChange={(e) => setWorkflow(e.target.value)}
                >
                  <option value="">Select workflow…</option>
                  {workflows.map((w) => (
                    <option key={w} value={w}>
                      {w} · v1
                    </option>
                  ))}
                </select>
              )}
              <div className="actions">
                <Button
                  disabled={current === 0 && !workflow}
                  onClick={() => review(next)}
                >
                  {next}
                  <ArrowRight />
                </Button>
                {current > 0 && (
                  <Button
                    variant="outline"
                    onClick={() => review('Mark failed')}
                  >
                    Mark failed
                  </Button>
                )}
              </div>
            </>
          )}
        </section>
      )}
      <div className="history">
        <h3>
          <History />
          Activity
        </h3>
        {[...(r.events ?? [])].reverse().map((e) => (
          <div key={e.label}>
            {e.label} · Maya Chen<small>{date(e.time)}</small>
          </div>
        ))}
        <div>
          Received · Maya Chen
          <small>
            <Clock3 />
            {date(r.received)}
          </small>
        </div>
      </div>
      <Dialog
        open={!!confirm}
        onOpenChange={(v) => {
          if (!v) review('')
        }}
      >
        <DialogContent>
          <DialogTitle>
            {confirm} · {r.id}
          </DialogTitle>
          <DialogDescription>{workflow || r.workflow} · v1</DialogDescription>
          <div className="move">
            {current === 0 ? 'Unassigned' : r.step}
            <ArrowRight />
            {destination}
          </div>
          {destination === 'Failed' && (
            <label>
              Failure reason
              <Input
                value={reason}
                onChange={(e) => explain(e.target.value)}
                placeholder="Describe what went wrong"
              />
            </label>
          )}
          {['Completed', 'Failed'].includes(destination) && (
            <p>This closes the sample. You cannot advance it again.</p>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button
              disabled={destination === 'Failed' && !reason.trim()}
              onClick={apply}
            >
              Confirm{' '}
              {destination === 'Failed'
                ? 'failure'
                : destination === 'Completed'
                  ? 'completion'
                  : current === 0
                    ? 'assignment'
                    : 'review'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
