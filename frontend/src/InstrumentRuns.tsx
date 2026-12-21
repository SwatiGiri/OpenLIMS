import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { api, request, errorMessage } from './api'
import { useWorkspace } from './workspace'
import { usePendingWrite } from './navigationGuard'
import { Button } from './system/ui/button'
import { Input } from './system/ui/input'
import { Card } from './system/ui/card'

type Source = {
  id: number
  name: string
  code: string
  enabled: boolean
  heartbeat: string | null
  instrument_id: number
  instrument_type: string
}
type Job = {
  id: number
  source_id: number
  batch_id: number
  status: string
  protocol: string
  external_id: string | null
  total: number
  passed: number
}
type Item = {
  id: number
  well: string
  accession: string
  status: string | null
  detail: string
  workflow_event: number | null
}
type Detail = Job & {
  items: Item[]
  plates: { source: string; destination: string }
  run: { started: string; ended: string; external_id: string } | null
}
type Dashboard = {
  sources: Source[]
  jobs: Job[]
  issues: {
    id: number
    event: number
    accession: string | null
    reason: string
    resolution: string | null
  }[]
  events: {
    id: number
    kind: string
    source_id: number
    created_at: string
    status: string
    attempts: number
  }[]
  audit: {
    id: number
    source_id: number
    name: string | null
    action: string
    event: number | null
    created_at: string
  }[]
}
type Write = (path: string, body?: unknown) => Promise<number | undefined>
const input =
  'block rounded-md border bg-background px-3 h-9 w-full mt-1 text-sm'
const line = 'flex flex-wrap gap-3 items-center border-b py-3 last:border-0'
const when = (value?: string | null) =>
  value ? new Date(value).toLocaleString() : '—'
const tones: Record<string, string> = {
  SUCCESS: 'bg-emerald-100 text-emerald-900',
  FAILED: 'bg-red-100 text-red-900',
  HELD: 'bg-amber-100 text-amber-900',
  MISSING: 'bg-orange-100 text-orange-900',
  pending: 'bg-sky-100 text-sky-900',
}

function Plate({ job }: { job: Detail }) {
  const [well, select] = useState('A01')
  const item = job.items.find((i) => i.well === well)
  return (
    <Card className="p-5 gap-4">
      <div>
        <h2 className="font-semibold">
          WL-{job.id} · {job.run?.external_id || 'Awaiting run'} · {job.status}
        </h2>
        <p>
          {job.plates.source} → {job.plates.destination} · {job.items.length}{' '}
          samples · {job.protocol}
        </p>
        <p className="text-muted-foreground">
          Started {when(job.run?.started)} · Ended {when(job.run?.ended)}
        </p>
      </div>
      <div className="overflow-x-auto">
        <div className="grid grid-cols-12 min-w-[520px] max-w-[740px] gap-1 p-1">
          {Array.from({ length: 96 }, (_, i) => {
            const position =
              'ABCDEFGH'[Math.floor(i / 12)] +
              String((i % 12) + 1).padStart(2, '0')
            const row = job.items.find((r) => r.well === position)
            const status = row?.status || 'pending'
            return (
              <button
                key={position}
                disabled={!row}
                aria-pressed={well === position}
                aria-label={[
                  position,
                  row?.accession,
                  row ? status : 'empty',
                ].join(' ')}
                onClick={() => select(position)}
                className={
                  'rounded-md py-2 text-xs font-medium ' +
                  (row ? tones[status] : 'bg-muted text-muted-foreground') +
                  (position === well ? ' ring-2 ring-primary' : '')
                }
              >
                {position}
              </button>
            )
          })}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        {Object.entries(tones).map(([s, t]) => (
          <span key={s} className={'px-2 py-1 rounded ' + t}>
            {s} ·{' '}
            {job.items.filter((i) => (i.status || 'pending') === s).length}
          </span>
        ))}
      </div>
      {item && (
        <div className="p-3 bg-muted rounded-lg break-words" aria-live="polite">
          <strong>
            {well} · {item.accession}
          </strong>{' '}
          · {item.status || 'Awaiting result'} {item.detail}
          {item.workflow_event && <p>Workflow event #{item.workflow_event}</p>}
        </div>
      )}
    </Card>
  )
}

function Planner({
  sources,
  write,
  busy,
  open,
}: {
  sources: Source[]
  write: Write
  busy: boolean
  open: (id: number) => void
}) {
  const { batches, samples, workflows } = useWorkspace()
  const [bid, set] = useState(0)
  const [ids, choose] = useState<number[]>([])
  const batch = batches.find((b) => b.id === bid)
  const flow = workflows.find((w) => w.id === batch?.workflow_id)
  const step = batch && flow?.steps[batch.step]
  const lotType = step?.reagent_type
  const lots = useQuery({
    queryKey: ['run-lots', lotType],
    queryFn: () => api.reagents(undefined, lotType || undefined),
    enabled: !!lotType,
  })
  const eligible = (id: number) =>
    samples
      .filter((s) => {
        const b = batches.find((row) => row.id === id)
        return (
          b?.sample_ids.includes(s.id) &&
          s.current_step === b.step &&
          s.workflow_id === b.workflow_id &&
          s.status === 'in-progress'
        )
      })
      .sort((a, b) => a.id - b.id)
  const members = eligible(bid)
  return (
    <Card className="p-5 gap-3">
      <h2 className="font-semibold">New instrument worklist</h2>
      <p>
        Use synthetic samples. Wells are assigned by sample ID, starting at A01.
        Routing follows the published workflow version.
      </p>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          const id = await write('/batches/' + bid + '/worklists', {
            source_id: Number(data.get('source')),
            sample_ids: ids,
            lot_id: Number(data.get('lot')) || null,
            protocol: data.get('protocol'),
            source_plate: data.get('source_plate'),
            destination_plate: data.get('destination_plate'),
            target: step?.success_step || null,
            failure_target: step?.exception_step || null,
          })
          if (id) open(id)
        }}
      >
        <label>
          Batch
          <select
            className={input}
            required
            value={bid || ''}
            onChange={(e) => {
              const n = Number(e.target.value)
              set(n)
              choose(
                eligible(n)
                  .slice(0, 96)
                  .map((s) => s.id),
              )
            }}
          >
            <option value="">Choose batch</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        {batch && (
          <div key={bid} className="space-y-4">
            <div className="flex items-center gap-3">
              {step?.label} · {ids.length} of {members.length} eligible samples
              <button
                className="underline"
                type="button"
                onClick={() =>
                  choose(
                    ids.length ? [] : members.slice(0, 96).map((s) => s.id),
                  )
                }
              >
                {ids.length ? 'Clear' : 'Select up to 96'}
              </button>
            </div>
            <div className="max-h-36 overflow-auto grid grid-cols-2 md:grid-cols-4 gap-2">
              {members.map((s) => (
                <label key={s.id}>
                  <input
                    type="checkbox"
                    checked={ids.includes(s.id)}
                    disabled={!ids.includes(s.id) && ids.length >= 96}
                    onChange={(e) =>
                      choose(
                        e.target.checked
                          ? [...ids, s.id]
                          : ids.filter((id) => id !== s.id),
                      )
                    }
                  />{' '}
                  {s.accession}
                </label>
              ))}
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <label>
                Instrument
                <select name="source" className={input} required>
                  <option value="">Choose source</option>
                  {sources
                    .filter(
                      (s) =>
                        s.enabled &&
                        (!step?.instrument_type ||
                          s.instrument_type.toLowerCase() ===
                            step.instrument_type.toLowerCase()),
                    )
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Protocol and version
                <Input
                  required
                  maxLength={100}
                  name="protocol"
                  readOnly={!!step?.protocol}
                  defaultValue={step?.protocol || 'Synthetic run v1'}
                />
              </label>
              <label>
                Source plate ID
                <Input name="source_plate" required maxLength={80} />
              </label>
              <label>
                Destination plate ID
                <Input name="destination_plate" required maxLength={80} />
              </label>
              <p>
                On success ·{' '}
                {step?.success_step
                  ? flow?.steps[step.success_step].label
                  : 'Hold for review'}
              </p>
              <p>
                On sample failure ·{' '}
                {step?.exception_step
                  ? flow?.steps[step.exception_step].label
                  : 'Hold for review'}
              </p>
              {lotType && (
                <label>
                  {lotType} lot
                  <select name="lot" className={input} required>
                    <option value="">Choose lot</option>
                    {lots.data?.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.lot_number}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <Button disabled={busy || !ids.length}>Create worklist</Button>
          </div>
        )}
      </form>
    </Card>
  )
}

export default function InstrumentRuns() {
  const { user, reload, batches } = useWorkspace()
  const admin = user.role === 'admin',
    operator = user.role === 'lab_user'
  const [tab, switchTab] = useState('Runs')
  const [id, select] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failure, fail] = useState('')
  const [key, reveal] = useState('')
  const [payload, show] = useState('')
  const save = usePendingWrite()
  const query = useQuery({
    queryKey: ['instrument-runs', user.id],
    queryFn: () => request<Dashboard>('/instrument-runs'),
    refetchInterval: 10000,
  })
  const detail = useQuery({
    queryKey: ['run-detail', id, user.id],
    queryFn: () => request<Detail>('/instrument-runs/' + id),
    enabled: !!id && tab === 'Runs',
    refetchInterval: 10000,
  })
  const instruments = useQuery({
    queryKey: ['run-instruments'],
    queryFn: () => api.instruments(),
    enabled: admin,
  })
  const data = query.data
  const write: Write = async (path, body = {}) => {
    if (busy) return
    fail('')
    setBusy(true)
    try {
      const result = await save(() =>
        request<{ id: number; secret?: string }>(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      )
      if (result.secret) reveal('Source ' + result.id + ' · ' + result.secret)
      await query.refetch()
      if (id) void detail.refetch()
      reload()
      return result.id
    } catch (e) {
      fail(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  if (!data)
    return (
      <p>
        {query.error ? errorMessage(query.error) : 'Loading instrument runs…'}
      </p>
    )
  const source = (sid: number) => data.sources.find((s) => s.id === sid)?.code
  const tabs = [
    'Runs',
    ...(operator ? ['New worklist'] : []),
    'Sources',
    'Exceptions',
    'Events',
    'History',
  ]
  const active = data.jobs.filter((j) =>
    ['claimed', 'running', 'paused', 'pending'].includes(j.status),
  )
  return (
    <div className="space-y-5 text-sm">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">
            Instrument runs
          </h1>
          <p className="text-muted-foreground">
            Hamilton simulator · {active.length} open worklists ·{' '}
            {data.issues.filter((i) => !i.resolution).length} open exceptions
          </p>
        </div>
        {import.meta.env.VITE_LOCAL_SIMULATOR === '1' &&
          window.location.hostname === '127.0.0.1' &&
          operator && (
            <a
              className="text-primary underline"
              target="_blank"
              rel="noopener noreferrer"
              href="http://127.0.0.1:5176/"
            >
              Open Hamilton simulator ↗
            </a>
          )}
        {admin && (
          <Link to="/integrations" className="underline">
            Outbound webhooks
          </Link>
        )}
        <Button
          variant="outline"
          onClick={() => {
            void query.refetch()
            if (id) void detail.refetch()
            reload()
          }}
        >
          Refresh
        </Button>
      </header>
      <nav className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Button
            key={t}
            variant={t === tab ? 'default' : 'outline'}
            onClick={() => {
              switchTab(t)
              reveal('')
              show('')
              fail('')
            }}
          >
            {t}
          </Button>
        ))}
      </nav>
      {(failure || query.error) && (
        <p role="alert" className="text-destructive">
          {failure || errorMessage(query.error)}
        </p>
      )}
      {tab === 'New worklist' && (
        <Planner
          sources={data.sources}
          busy={busy}
          write={write}
          open={(n) => {
            select(n)
            switchTab('Runs')
          }}
        />
      )}
      {tab === 'Runs' && (
        <>
          {detail.error && <p role="alert">{errorMessage(detail.error)}</p>}
          {id > 0 && detail.data && <Plate key={id} job={detail.data} />}
          <Card className="px-5 py-2 gap-0">
            {!data.jobs.length && (
              <p className="py-4">
                No runs yet. Register an instrument in Inventory, connect a
                source as an admin, then create a worklist as a lab user.
              </p>
            )}
            {data.jobs.map((j) => (
              <div className={line} key={j.id}>
                <button className="text-left grow" onClick={() => select(j.id)}>
                  <strong>
                    WL-{j.id} · {source(j.source_id)} ·{' '}
                    {j.external_id || j.protocol}
                  </strong>
                  <p className="text-muted-foreground">
                    {batches.find((b) => b.id === j.batch_id)?.name} ·{' '}
                    {j.status} · {j.passed}/{j.total} successful
                  </p>
                </button>
                <Button variant="outline" onClick={() => select(j.id)}>
                  View plate
                </Button>
                {operator && active.includes(j) && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      const note = window.prompt(
                        'Reason for closing the worklist? This does not stop equipment.',
                      )
                      if (note)
                        void write('/instrument-runs/' + j.id + '/cancel', {
                          note,
                        })
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            ))}
          </Card>
        </>
      )}
      {tab === 'Sources' && (
        <Card className="p-5 gap-3">
          {admin && (
            <form
              className="flex items-end flex-wrap gap-3"
              onSubmit={(e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                void write('/integration-sources', {
                  name: f.get('name'),
                  instrument_id: Number(f.get('instrument')),
                })
              }}
            >
              <label>
                Source name
                <Input
                  required
                  maxLength={80}
                  name="name"
                  placeholder="Hamilton simulator"
                />
              </label>
              <label>
                Instrument
                <select className={input} required name="instrument">
                  <option value="">Choose instrument</option>
                  {instruments.data
                    ?.filter(
                      (i) =>
                        !data.sources.some((s) => s.instrument_id === i.id),
                    )
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.instrument_id}
                      </option>
                    ))}
                </select>
              </label>
              <Button disabled={busy}>Register source</Button>
            </form>
          )}
          {instruments.error && (
            <p role="alert">{errorMessage(instruments.error)}</p>
          )}
          {key && (
            <div role="status" className="p-3 bg-muted break-all">
              Save this credential now. It is shown once.
              <p className="font-mono">{key}</p>
              <Button onClick={() => reveal('')}>Dismiss</Button>
            </div>
          )}
          {!data.sources.length && <p>No instrument connections yet.</p>}
          {data.sources.map((s) => (
            <div key={s.id} className={line}>
              <div className="grow">
                <strong>
                  #{s.id} · {s.name} · {s.code}
                </strong>
                <p>
                  {s.enabled ? 'Enabled' : 'Disabled'} · Last heartbeat{' '}
                  {when(s.heartbeat)}
                </p>
              </div>
              {admin &&
                ['rotate', s.enabled ? 'disable' : 'enable'].map((action) => (
                  <Button
                    key={action}
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          action +
                            ' source ' +
                            s.name +
                            '? Rotating invalidates the current key immediately.',
                        )
                      ) {
                        reveal('')
                        void write(
                          '/integration-sources/' + s.id + '/' + action,
                        )
                      }
                    }}
                  >
                    {action === 'rotate'
                      ? 'Rotate key'
                      : s.enabled
                        ? 'Disable'
                        : 'Enable'}
                  </Button>
                ))}
            </div>
          ))}
        </Card>
      )}
      {tab === 'Exceptions' && (
        <Card className="px-5 gap-0">
          {!data.issues.length && <p>No exceptions recorded.</p>}
          {data.issues.map((i) => (
            <div key={i.id} className={line}>
              <div className="grow">
                Event #{i.event} · {i.accession} {i.reason}
                <p>{i.resolution ? 'Resolved · ' + i.resolution : 'Open'}</p>
              </div>
              {!i.resolution && operator && (
                <Button
                  disabled={busy}
                  onClick={() => {
                    const note = window.prompt(
                      'Document resolution. This will not change sample status.',
                    )
                    if (note)
                      void write(
                        '/integration-exceptions/' + i.id + '/resolve',
                        { note },
                      )
                  }}
                >
                  Resolve
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}
      {tab === 'Events' && (
        <Card className="px-5 gap-0">
          {payload && (
            <>
              <Button variant="outline" onClick={() => show('')}>
                Close report
              </Button>
              <pre className="overflow-auto max-h-72 text-xs">{payload}</pre>
            </>
          )}
          {!data.events.length && <p>No incoming events yet.</p>}
          {data.events.map((e) => (
            <div key={e.id} className={line}>
              <div className="grow">
                #{e.id} · {source(e.source_id)} · {e.kind}
                <p>
                  {when(e.created_at)} · {e.status} · {e.attempts} attempts
                </p>
              </div>
              {admin && (
                <Button
                  variant="outline"
                  onClick={async () => {
                    try {
                      show(
                        JSON.stringify(
                          await request('/inbound-events/' + e.id),
                          null,
                          2,
                        ),
                      )
                    } catch (err) {
                      fail(errorMessage(err))
                    }
                  }}
                >
                  View report
                </Button>
              )}
              {admin && ['dead', 'retry'].includes(e.status) && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void write('/inbound-events/' + e.id + '/retry')
                  }
                >
                  Retry
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}
      {tab === 'History' && (
        <Card className="px-5 gap-0">
          {!data.audit.length && <p>No activity yet.</p>}
          {data.audit.map((a) => (
            <div key={a.id} className={line}>
              {when(a.created_at)} · {source(a.source_id)} ·{' '}
              {a.name || 'Integration'} · {a.action}{' '}
              {a.event ? ' · Event #' + a.event : ''}
            </div>
          ))}
        </Card>
      )}
    </div>
  )
}
