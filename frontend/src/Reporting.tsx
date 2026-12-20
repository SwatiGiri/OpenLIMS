import { useState, useMemo } from 'react'
import { Link, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Workflow as WorkflowIcon,
  Users,
  History,
  Plus,
} from 'lucide-react'
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts'
import { Button } from './system/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from './system/ui/card'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from './system/ui/chart'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from './system/ui/dropdown-menu'
import { Input } from './system/ui/input'
import {
  request,
  errorMessage,
  latestWorkflows,
  type Account,
  type Sample,
  type Workflow,
  type Status,
  type SampleType,
  type Batch,
} from './api'
import { workflowActivity } from './activity'

type Filter = {
  status?: Status
  step?: string
  workflow?: number
  from?: string
  to?: string
  period?: 'received' | 'completed'
  type?: SampleType
}
type Props = {
  user: Account
  samples: Sample[]
  workflows: Workflow[]
  batches: Batch[]
  batchError?: boolean
  batchesPending?: boolean
  mode: 'overview' | 'audit'
  days: number
  setDays: (days: number) => void
  openSamples: (filter: Filter) => void
  openSample: (id: number) => void
  navigate: (path: string) => void
  refresh: number
}
type Entry = {
  sample_id: number
  accession: string
  occurred_at: string
  actor: string
  action: string
  workflow: string | null
  revision: number
}
type Activity = {
  date: string
  received: number
  assigned: number
  transitions: number
}

const day = 86400000
const utc = (time: number) => new Date(time).toISOString().slice(0, 10)
const short = (time: number | string) =>
  new Date(time).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  })
const title = 'text-[26px] font-semibold tracking-tight'
const number = (n: number) => n.toLocaleString('en-US')
const fail = (error: unknown, retry: () => void) => (
  <div role="alert" className="px-5 py-4 text-destructive">
    {errorMessage(error)}{' '}
    <Button variant="outline" onClick={retry}>
      Retry
    </Button>
  </div>
)

function Audit({ user, openSample, navigate, refresh, mode }: Props) {
  const brief = mode === 'overview'
  const [input, setInput] = useState('')
  const [query, search] = useState('')
  const location = useSearch({ strict: false }) as {
    date?: string
    page?: number
  }
  const date = brief ? undefined : location.date
  const offset = brief ? 0 : ((location.page ?? 1) - 1) * 25
  function page(value: number) {
    const params = new URLSearchParams()
    if (date) params.set('date', date)
    if (value) params.set('page', String(value / 25 + 1))
    navigate('/audit-log' + (params.size ? '?' + params : ''))
  }
  const limit = brief ? 5 : 25
  const params = new URLSearchParams({
    q: query,
    offset: String(offset),
    limit: String(limit),
  })
  if (date) params.set('date', date)
  const audit = useQuery({
    queryKey: [
      'reports',
      'audit',
      user.id,
      date,
      query,
      offset,
      limit,
      refresh,
    ],
    queryFn: ({ signal }) =>
      request<{ items: Entry[]; has_more: boolean }>(
        '/reports/audit?' + params,
        { signal },
      ),
  })
  return (
    <>
      {brief ? (
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-base">Recent sample activity</h2>
          <Button variant="link" onClick={() => navigate('/audit-log')}>
            Audit log <ArrowRight />
          </Button>
        </div>
      ) : (
        <>
          <h1 className={title}>Sample audit log</h1>
          <div className="flex gap-2 items-center">
            <Input
              aria-label="Activity date (UTC)"
              type="date"
              className="w-auto"
              value={date ?? ''}
              onChange={(e) =>
                navigate(
                  '/audit-log' +
                    (e.target.value ? '?date=' + e.target.value : ''),
                )
              }
            />
            <span className="text-xs text-muted-foreground">UTC</span>
            {date && (
              <Button variant="link" onClick={() => navigate('/audit-log')}>
                All dates
              </Button>
            )}
          </div>
          <form
            className="flex gap-2 max-w-xl"
            onSubmit={(e) => {
              e.preventDefault()
              search(input.trim())
              page(0)
            }}
          >
            <Input
              type="search"
              placeholder="Sample ID, actor, workflow or action"
              aria-label="Search sample activity"
              maxLength={120}
              value={input}
              onChange={(e) => {
                setInput(e.target.value)
                if (!e.target.value) {
                  search('')
                  page(0)
                }
              }}
            />
            <Button>Search</Button>
            {query && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setInput('')
                  search('')
                  page(0)
                }}
              >
                Clear
              </Button>
            )}
          </form>
        </>
      )}
      <div className="rounded-xl border overflow-auto">
        {audit.isError ? (
          fail(audit.error, audit.refetch)
        ) : !audit.data ? (
          <p className="p-5" role="status">
            Loading activity…
          </p>
        ) : !audit.data.items.length ? (
          <p className="p-5">No matching activity.</p>
        ) : (
          <table className="text-[13px] text-left w-full min-w-[750px]">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                {['Sample ID', 'Action', 'Workflow', 'Actor', 'Time (UTC)'].map(
                  (v) => (
                    <th key={v} className="font-medium px-4 py-3">
                      {v}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {audit.data.items.map((e) => (
                <tr
                  className="border-t cursor-pointer hover:bg-muted/50 [&>td]:px-4 [&>td]:py-3"
                  key={e.sample_id + ':' + e.revision}
                  onClick={() => openSample(e.sample_id)}
                >
                  <td>
                    <button className="font-medium text-primary break-all">
                      {e.accession}
                    </button>
                  </td>
                  <td>{e.action}</td>
                  <td>{e.workflow ?? '—'}</td>
                  <td>{e.actor}</td>
                  <td className="whitespace-nowrap">
                    {new Date(e.occurred_at)
                      .toISOString()
                      .slice(0, 19)
                      .replace('T', ' ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {!brief && audit.data && (
        <div className="flex items-center gap-2 justify-end">
          <span className="text-muted-foreground mr-auto">
            Page {offset / limit + 1}
          </span>
          <Button
            variant="outline"
            disabled={!offset}
            onClick={() => page(offset - limit)}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            disabled={!audit.data.has_more}
            onClick={() => page(offset + limit)}
          >
            Next
          </Button>
        </div>
      )}
    </>
  )
}

function PeriodMenu({ days, setDays }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          <CalendarDays />
          Last {days} days
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {[7, 14, 30].map((n) => (
          <DropdownMenuItem key={n} onSelect={() => setDays(n)}>
            Last {n} days
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function System(props: Props) {
  const { user, days, navigate, refresh, workflows } = props
  const activity = useQuery({
    queryKey: ['reports', 'activity', user.id, days, refresh],
    queryFn: ({ signal }) =>
      request<Activity[]>('/reports/activity?days=' + days, { signal }),
  })
  const totalEvents =
    activity.data?.reduce(
      (n, d) => n + d.received + d.assigned + d.transitions,
      0,
    ) ?? 0
  const latest = latestWorkflows(workflows)
  const config = {
    received: { label: 'Received', color: '#2563eb' },
    assigned: { label: 'Assigned', color: '#16ac91' },
    transitions: { label: 'Transitions', color: '#accaff' },
  }
  return (
    <>
      <div className="flex items-center flex-wrap gap-2">
        <h1 className={title + ' mr-auto'}>System overview</h1>
        <PeriodMenu {...props} />
        <Button onClick={() => navigate('/workflows/new')}>
          <Plus />
          New workflow
        </Button>
      </div>
      <div className="grid gap-5 xl:grid-cols-[1.75fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Record activity</CardTitle>
            <CardAction className="text-xs text-muted-foreground">
              UTC
            </CardAction>
          </CardHeader>
          {activity.isError ? (
            fail(activity.error, activity.refetch)
          ) : !activity.data ? (
            <p role="status" className="px-4">
              Loading activity…
            </p>
          ) : (
            <CardContent>
              <div>
                <strong className="text-[27px] font-semibold tracking-tight">
                  {number(totalEvents)}
                </strong>{' '}
                {totalEvents === 1 ? 'event' : 'events'}
              </div>
              <ChartContainer
                className="aspect-auto h-48 mt-2 w-full"
                config={config}
              >
                <BarChart
                  className="cursor-pointer"
                  throttledEvents={[]}
                  onClick={(s) => {
                    const date = s.activeLabel
                    if (date) navigate('/audit-log?date=' + date)
                  }}
                  data={activity.data}
                  margin={{ left: -20, right: 12 }}
                >
                  <CartesianGrid vertical={false} strokeDasharray="3 4" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={short}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={20}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  {Object.keys(config).map((k) => (
                    <Bar
                      key={k}
                      dataKey={k}
                      fill={'var(--color-' + k + ')'}
                      stackId="total"
                      maxBarSize={38}
                      isAnimationActive={false}
                    />
                  ))}
                </BarChart>
              </ChartContainer>
              <div className="flex flex-wrap justify-center gap-4 mt-2 text-xs text-muted-foreground">
                {Object.values(config).map((item) => (
                  <span className="flex gap-1.5 items-center" key={item.label}>
                    <i
                      className="size-2 rounded-xs"
                      style={{ background: item.color }}
                    />
                    {item.label}
                  </span>
                ))}
              </div>
            </CardContent>
          )}
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Administration</CardTitle>
          </CardHeader>
          <CardContent className="divide-y">
            {(
              [
                [
                  WorkflowIcon,
                  'Workflows',
                  latest.filter((w) => w.active).length +
                    ' active · ' +
                    workflows.length +
                    (workflows.length === 1 ? ' version' : ' versions'),
                  '/workflows',
                ],
                [Users, 'Users', 'Manage accounts and roles', '/users'],
                [
                  History,
                  'Sample audit log',
                  'Receipts, assignments and transitions',
                  '/audit-log',
                ],
              ] as const
            ).map(([Icon, label, help, path]) => (
              <button
                key={path}
                className="w-full flex gap-3 items-center text-left py-5 hover:text-primary"
                onClick={() => navigate(path)}
              >
                <Icon className="size-5" />
                <span className="font-medium">
                  {label}
                  <span className="block mt-1 text-xs font-normal text-muted-foreground">
                    {help}
                  </span>
                </span>
                <ChevronRight className="ml-auto size-4" />
              </button>
            ))}
          </CardContent>
        </Card>
      </div>
      <Audit {...props} />
    </>
  )
}

const metrics = [
  'Received',
  'Completed',
  'Median turnaround',
  'Completion rate',
]
function trendData(samples: Sample[], start: number, days: number) {
  // Bucket each timestamp once. Reception and completion can fall on different days.
  const bucket = () => ({ received: 0, finished: 0, times: [] as number[] })
  const buckets = Array.from({ length: days * 2 }, bucket)
  const current = bucket()
  const prior = bucket()
  const first = start - days * day
  const index = (t: number) => Math.floor((t - first) / day)
  for (const s of samples) {
    const receipt = Date.parse(s.received_at)
    const i = index(receipt)
    if (buckets[i]) {
      buckets[i].received++
      if (s.status === 'completed') buckets[i].finished++
      const period = i >= days ? current : prior
      period.received++
      if (s.status === 'completed') period.finished++
    }
    if (!s.completed_at) continue
    const done = Date.parse(s.completed_at)
    const j = index(done)
    if (!buckets[j]) continue
    const minutes = (done - receipt) / 60000
    buckets[j].times.push(minutes)
    const period = j >= days ? current : prior
    period.times.push(minutes)
  }
  function values({ received, finished, times }: ReturnType<typeof bucket>) {
    times.sort((a, b) => a - b)
    const n = times.length
    return [
      received,
      n,
      n
        ? Math.round(
            (times[Math.floor(n / 2)] + times[Math.floor((n - 1) / 2)]) / 2,
          )
        : null,
      received ? Math.round((100 * finished) / received) : null,
    ]
  }
  return {
    stats: values(current),
    previous: values(prior),
    daily: buckets.map(values),
  }
}
function Trends(props: Props) {
  const { days, samples, openSamples } = props
  const search = useSearch({ strict: false }) as { metric?: number }
  const metric = search.metric ?? 0
  const select = (i: number) =>
    props.navigate('/overview?days=' + days + '&metric=' + i)
  const end = Date.parse(utc(Date.now())) + day
  const start = end - days * day
  const { stats, daily, previous } = useMemo(
    () => trendData(samples, start, days),
    [samples, start, days],
  )
  const series = Array.from({ length: days }, (_, i) => {
    const t = start + i * day
    return {
      date: short(t),
      current: daily[days + i][metric],
      previous: daily[i][metric],
    }
  })
  function drill(from: number, to: number) {
    openSamples({
      from: utc(from),
      to: utc(to),
      period: metric === 1 || metric === 2 ? 'completed' : 'received',
    })
  }
  const unit = ['', '', ' min', '%'][metric]
  return (
    <>
      <div className="flex items-center gap-3 flex-wrap">
        <h1 className={title + ' mr-auto'}>Lab performance</h1>
        <PeriodMenu {...props} />
      </div>
      <Card className="gap-0 pt-0">
        <div className="grid grid-cols-2 md:grid-cols-4 border-b">
          {metrics.map((label, i) => (
            <button
              className="text-left py-5 px-4 lg:px-6 border-r last:border-0 hover:bg-muted/50 aria-pressed:bg-blue-50/40 aria-pressed:shadow-[inset_0_-2px_var(--color-primary)]"
              aria-pressed={metric === i}
              key={label}
              onClick={() => select(i)}
            >
              <p className="text-[13px] text-muted-foreground font-medium">
                {label}
              </p>
              <strong className="text-[26px] font-semibold tracking-tight">
                {stats[i] === null
                  ? '—'
                  : number(stats[i]) + ['', '', ' min', '%'][i]}
              </strong>
              <span className="block text-xs text-muted-foreground mt-1">
                Previous{' '}
                {previous[i] === null
                  ? '—'
                  : number(previous[i]) + ['', '', ' min', '%'][i]}
              </span>
            </button>
          ))}
        </div>
        <CardContent className="pt-4 sm:px-6">
          <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span className="flex gap-2 items-center">
                <i className="w-4 border-t-2 border-primary" />
                {short(start)} – {short(end - day)}
              </span>
              <span className="flex gap-2 items-center">
                <i className="w-4 border-t-2 border-dashed border-slate-400" />
                {short(start - days * day)} – {short(start - day)}
              </span>
            </div>
            <Button
              variant="link"
              size="sm"
              onClick={() => drill(start, end - day)}
            >
              View samples <ArrowRight />
            </Button>
          </div>
          {series.some((s) => s.current !== null || s.previous !== null) ? (
            <ChartContainer
              className="aspect-auto w-full h-[220px]"
              config={{
                current: { label: metrics[metric] + unit, color: '#2563eb' },
                previous: { label: 'Previous period' + unit, color: '#97a6bd' },
              }}
            >
              <AreaChart
                throttledEvents={[]}
                data={series}
                className="cursor-pointer"
                margin={{ left: 0, right: 18, top: 8 }}
                onClick={(s) => {
                  if (s.activeTooltipIndex != null) {
                    const t = start + Number(s.activeTooltipIndex) * day
                    drill(t, t)
                  }
                }}
              >
                <defs>
                  <linearGradient id="labFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#3678f5" stopOpacity={0.22} />
                    <stop
                      offset="100%"
                      stopColor="#3678f5"
                      stopOpacity={0.01}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} strokeDasharray="3 4" />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={10}
                  minTickGap={18}
                  height={36}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                  width={metric === 2 ? 80 : 42}
                  unit={unit}
                  tickMargin={8}
                />
                <ChartTooltip
                  content={<ChartTooltipContent indicator="line" />}
                />
                <Area
                  dataKey="previous"
                  type="monotone"
                  stroke="var(--color-previous)"
                  strokeDasharray="5 5"
                  fill="none"
                  strokeWidth={1.75}
                  dot={metric > 1}
                  isAnimationActive={false}
                />
                <Area
                  dataKey="current"
                  type="monotone"
                  stroke="var(--color-current)"
                  strokeWidth={2.5}
                  fill="url(#labFill)"
                  dot={metric > 1}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ChartContainer>
          ) : (
            <p className="py-12 text-center text-muted-foreground">
              No observations in either period.
            </p>
          )}
          <p className="text-xs text-muted-foreground mt-2">
            {
              [
                'Samples received in the selected period.',
                'Samples completed in the selected period, regardless of receipt date.',
                'Minutes from receipt to completion for samples completed in the selected period.',
                'Share of samples received in the selected period that have since completed.',
              ][metric]
            }{' '}
            Dates in UTC, including today.
          </p>
        </CardContent>
      </Card>
    </>
  )
}

function Workload({
  samples,
  workflows,
  batches,
  batchError,
  batchesPending,
  openSample,
  openSamples,
  navigate,
}: Props) {
  const { batchCount, groups } = workflowActivity(workflows, samples, batches)
  return (
    <>
      <div className="flex flex-wrap gap-3 items-center">
        <h2 className="mr-auto text-lg font-semibold">Current workload</h2>
        <Button
          variant="outline"
          onClick={() => openSamples({ status: 'unassigned' })}
        >
          {samples.filter((s) => s.status === 'unassigned').length} unassigned
          <ChevronRight />
        </Button>
        <Button variant="outline" onClick={() => navigate('/batches')}>
          {batchError || batchesPending ? '—' : batchCount} running{' '}
          {batchCount === 1 && !batchError && !batchesPending
            ? 'batch'
            : 'batches'}
          <ChevronRight />
        </Button>
      </div>
      {!groups.length && (
        <p className="text-muted-foreground">
          No active or assigned workflows.
        </p>
      )}
      {groups.map(({ workflow: w, steps }) => (
        <Card key={w.id} className="pb-0">
          <CardHeader>
            <CardTitle>
              {w.name} · v{w.version}
              {!w.active && ' · Inactive'}
            </CardTitle>
            <CardAction>
              <Button size="sm" variant="link" asChild>
                <Link to="/workflows/$id" params={{ id: String(w.id) }}>
                  View diagram
                  <ArrowRight />
                </Link>
              </Button>
            </CardAction>
          </CardHeader>
          <div className="overflow-auto">
            <table className="text-left w-full min-w-[560px] text-[13px]">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  {['Step', 'Samples', 'Recent IDs', 'Running batches'].map(
                    (v) => (
                      <th key={v} className="px-4 py-2 font-medium">
                        {v}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {steps.map((s) => (
                  <tr key={s.key} className="border-t [&>td]:px-4 [&>td]:py-2">
                    <td>{s.label}</td>
                    <td>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          openSamples({ step: s.key, workflow: w.id })
                        }
                      >
                        {s.samples.length}
                      </Button>
                    </td>
                    <td>
                      {s.samples.slice(0, 5).map((r) => (
                        <Button
                          variant="link"
                          size="sm"
                          key={r.id}
                          onClick={() => openSample(r.id)}
                        >
                          {r.accession}
                        </Button>
                      ))}
                    </td>
                    <td>{batchError || batchesPending ? '—' : s.batches}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ))}
      <p className="text-xs text-muted-foreground">
        Each running batch counts once overall and once per occupied in-progress
        step.
      </p>
    </>
  )
}

export function Reporting(props: Props) {
  if (props.mode === 'audit')
    return props.user.role === 'lab_user' ? (
      <p role="alert">Only managers and administrators can view this log.</p>
    ) : (
      <Audit key="audit" {...props} />
    )
  if (props.user.role === 'admin') return <System {...props} />
  return (
    <>
      <Trends {...props} />
      <Workload {...props} />
    </>
  )
}
