import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Download,
  ArrowRight,
  CircleAlert,
  Clock3,
  ClipboardCheck,
  PauseCircle,
} from 'lucide-react'
import { ChartContainer, ChartTooltip, ChartTooltipContent } from './ui/chart'
import { Card, CardContent, CardHeader, CardTitle, CardAction } from './ui/card'
import { Button } from './ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from './ui/dropdown-menu'
import {
  active,
  assays,
  day,
  exportRows,
  formatMetric,
  held,
  late,
  metrics,
  midnight,
  now,
  review,
  short,
  soon,
  summarize,
  type Sample,
} from './model'
export type Explore = (name: string, rows: Sample[]) => void
export function Performance({
  data,
  explore,
  days,
  setDays,
  metric,
  select,
}: {
  data: Sample[]
  explore: Explore
  days: number
  setDays: (n: number) => void
  metric: number
  select: (i: number) => void
}) {
  const end = midnight + day,
    start = end - days * day
  const current = summarize(data, start, end)
  const past = summarize(data, start - days * day, start)
  const series = Array.from({ length: days }, (_, i) => {
    const t = start + i * day
    const today = summarize(data, t, t + day)
    return {
      date: short(t),
      value: +today.values[metric].toFixed(1),
      previous: +summarize(data, t - days * day, t - days * day + day).values[
        metric
      ].toFixed(1),
    }
  })

  const open = data.filter(active)
  const groups = assays
    .map((name) => ({ name, rows: open.filter((r) => r.assay === name) }))
    .sort((a, b) => b.rows.length - a.rows.length)
  const max = Math.max(...groups.map((g) => g.rows.length), 1)
  const spans = [
    ['Overdue', late, CircleAlert, 'text-rose-600'],
    ['Due within 4 hours', soon, Clock3, 'text-amber-600'],
    ['On hold', held, PauseCircle, 'text-slate-500'],
    ['Awaiting review', review, ClipboardCheck, 'text-blue-600'],
  ] as const
  function drill(i: number) {
    const t = start + i * day
    explore(
      (metric === 3 ? 'On-time releases' : metrics[metric]) + ' · ' + short(t),
      summarize(data, t, t + day).sets[metric],
    )
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-[26px] font-semibold tracking-tight">
          Lab performance
        </h1>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline">
              <CalendarDays />
              {short(start)} – {short(now)}, 2026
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
        <Button
          variant="outline"
          onClick={() => exportRows(current.sets[metric])}
        >
          <Download />
          Export
        </Button>
      </div>
      <Card className="gap-0 pt-0 pb-4">
        <div className="grid grid-cols-2 md:grid-cols-4 border-b">
          {metrics.map((label, i) => {
            const diff = current.values[i] - past.values[i]
            const up = diff >= 0
            const Arrow = up ? ArrowUpRight : ArrowDownRight
            return (
              <button
                key={label}
                aria-pressed={i === metric}
                className="relative text-left py-5 px-4 lg:px-6 hover:bg-muted/60 border-r last:border-0 border-b md:border-b-0 aria-pressed:bg-blue-50/40 aria-pressed:after:absolute aria-pressed:after:inset-x-0 aria-pressed:after:bottom-0 aria-pressed:after:bg-primary aria-pressed:after:h-[2px]"
                onClick={() => select(i)}
              >
                <div className="text-[13px] text-muted-foreground font-medium">
                  {label}
                </div>
                <div className="flex gap-x-3 items-baseline flex-wrap mt-1.5">
                  <strong className="text-[26px] lg:text-[30px] tracking-[-.045em] font-semibold tabular-nums">
                    {formatMetric(current.values[i], i)}
                  </strong>
                  <span
                    className={
                      'flex items-center gap-0.5 text-xs font-medium ' +
                      (diff === 0
                        ? 'text-muted-foreground'
                        : up === (i !== 2)
                          ? 'text-emerald-700'
                          : 'text-red-600')
                    }
                  >
                    <Arrow className="size-3.5" />
                    {Math.abs((diff * 100) / (past.values[i] || 1)).toFixed(1)}%
                  </span>
                </div>
              </button>
            )
          })}
        </div>
        <CardContent className="pt-5 sm:px-6">
          <div className="flex justify-between items-center flex-wrap gap-2 mb-4">
            <div className="flex gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-2">
                <i className="w-4 border-t-2 border-primary" />
                {short(start)} – {short(now)}
              </span>
              <span className="flex items-center gap-2">
                <i className="w-4 border-t-2 border-slate-400 border-dashed" />
                {short(start - days * day)} – {short(start - day)}
              </span>
            </div>
            <Button
              variant="link"
              size="sm"
              onClick={() =>
                explore(
                  (metric === 3 ? 'On-time releases' : metrics[metric]) +
                    ' · ' +
                    short(start) +
                    ' – ' +
                    short(now),
                  current.sets[metric],
                )
              }
              className="px-0 text-xs"
            >
              {metric === 3 ? 'View on-time releases' : 'View samples'}
              <ArrowRight />
            </Button>
          </div>
          <ChartContainer
            className="aspect-auto w-full h-[226px]"
            config={{
              value: { label: metrics[metric], color: '#2563eb' },
              previous: { label: 'Previous period', color: '#97a6bd' },
            }}
          >
            <AreaChart
              throttledEvents={[]}
              data={series}
              margin={{ left: 0, right: 16, top: 8, bottom: 0 }}
              onClick={(s) => {
                if (s.activeTooltipIndex != null)
                  drill(Number(s.activeTooltipIndex))
              }}
              className="cursor-pointer"
            >
              <defs>
                <linearGradient id="activityFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3678f5" stopOpacity={0.24} />
                  <stop offset="100%" stopColor="#3678f5" stopOpacity={0.015} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} strokeDasharray="3 4" />
              <XAxis
                dataKey="date"
                axisLine={false}
                tickLine={false}
                tickMargin={12}
                minTickGap={20}
                height={36}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                width={40}
                tickMargin={10}
                tickCount={5}
                unit={metric === 3 ? '%' : metric === 2 ? 'h' : ''}
              />
              <ChartTooltip
                cursor={{ stroke: '#a3b4d9', strokeDasharray: '4 3' }}
                content={<ChartTooltipContent indicator="line" />}
              />
              <Area
                dataKey="previous"
                type="monotone"
                stroke="var(--color-previous)"
                strokeDasharray="5 5"
                fill="none"
                strokeWidth={1.75}
                isAnimationActive={false}
              />
              <Area
                dataKey="value"
                type="monotone"
                stroke="var(--color-value)"
                strokeWidth={2.5}
                fill="url(#activityFill)"
                activeDot={{ r: 5 }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ChartContainer>
        </CardContent>
      </Card>
      <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <Card className="gap-3">
          <CardHeader className="sm:px-6 pt-1">
            <CardTitle className="text-base">
              Open samples by workflow
            </CardTitle>
            <CardAction>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => explore('Open samples', open)}
              >
                {open.length} open <ChevronRight />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="sm:px-6">
            <div className="flex gap-3 flex-wrap mb-3 text-xs text-muted-foreground">
              {['Received', 'Processing', 'Review', 'On hold'].map((v, i) => (
                <span key={v} className="flex items-center gap-1.5">
                  <i
                    className={
                      'size-2 rounded-[2px] ' +
                      [
                        'bg-blue-200',
                        'bg-blue-600',
                        'bg-teal-500',
                        'bg-amber-400',
                      ][i]
                    }
                  />
                  {v}
                </span>
              ))}
            </div>
            {groups.map((g) => (
              <button
                key={g.name}
                onClick={() => explore(g.name + ' · Open samples', g.rows)}
                className="flex items-center gap-3 w-full text-left h-10 text-[13px] hover:text-primary"
              >
                <span className="w-[36%]">{g.name}</span>
                <span className="flex flex-1 h-3.5">
                  {['Received', 'Processing', 'Review', 'On hold'].map(
                    (stage, i) => (
                      <span
                        key={stage}
                        title={
                          stage +
                          ' · ' +
                          g.rows.filter((r) => r.stage === stage).length
                        }
                        style={{
                          width:
                            (g.rows.filter((r) => r.stage === stage).length /
                              max) *
                              100 +
                            '%',
                        }}
                        className={
                          [
                            'bg-blue-200',
                            'bg-blue-600',
                            'bg-teal-500',
                            'bg-amber-400',
                          ][i]
                        }
                      />
                    ),
                  )}
                </span>
                <span className="font-medium tabular-nums w-7 text-right">
                  {g.rows.length}
                </span>
              </button>
            ))}
          </CardContent>
        </Card>
        <Card className="gap-1">
          <CardHeader className="sm:px-6 pt-1 pb-2">
            <CardTitle className="text-base">Needs attention</CardTitle>
          </CardHeader>
          <CardContent className="sm:px-6 divide-y">
            {spans.map(([label, test, Icon, color]) => {
              const matches = open.filter(test).sort((a, b) => a.due - b.due)
              return (
                <button
                  key={label}
                  className="flex gap-3 w-full items-center h-[54px] text-[13px] hover:text-primary"
                  onClick={() => explore(label, [...matches])}
                >
                  <Icon className={'size-[17px] ' + color} />
                  {label}
                  <b className="ml-auto font-medium tabular-nums">
                    {matches.length}
                  </b>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </button>
              )
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
