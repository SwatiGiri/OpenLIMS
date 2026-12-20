import { BarChart, Bar, CartesianGrid, XAxis, YAxis } from 'recharts'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { ChartContainer, ChartTooltip, ChartTooltipContent } from './ui/chart'
import { Card, CardHeader, CardContent, CardTitle, CardAction } from './ui/card'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import {
  labs,
  active,
  held,
  late,
  hour,
  now,
  stamp,
  num,
  type Sample,
} from './model'
import type { Explore } from './Performance'

// System activity is reconstructed from the preview event log.
export function SystemOverview({
  data,
  explore,
  audit,
}: {
  data: Sample[]
  explore: Explore
  audit: () => void
}) {
  const recent = data.filter((r) =>
    r.events.some((e) => e.when > now - 24 * hour),
  )
  const events = recent
    .flatMap((r) => r.events)
    .filter((e) => e.when > now - 24 * hour)
  const hours = Array.from({ length: 24 }, (_, i) => {
    const start = now - (24 - i) * hour
    const window = events.filter(
      (e) => e.when > start && e.when <= start + hour,
    )
    return {
      time: stamp(start + hour).split(', ')[1],
      received: window.filter((e) => e.what === 'Sample received').length,
      released: window.filter((e) => e.what === 'Record released').length,
      other: window.filter(
        (e) => !['Sample received', 'Record released'].includes(e.what),
      ).length,
    }
  })
  const holds = data.filter(held)
  const stalled = data.filter(
    (r) => active(r) && r.events.at(-1)!.when < now - 24 * hour,
  )
  const missing = data.filter((r) => r.issue === 'Incomplete request')
  const problems = [
    ['No update in 24 hours', stalled],
    ['Incomplete requests', missing],
    ['Records on hold', holds],
  ] as const
  return (
    <>
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <h1 className="text-[26px] font-semibold tracking-tight">
          System overview
        </h1>
        <Button variant="outline" onClick={audit}>
          Open audit log <ArrowRight />
        </Button>
      </div>
      <div className="grid xl:grid-cols-[1.7fr_1fr] gap-5">
        <Card>
          <CardHeader className="sm:px-6">
            <CardTitle>Record activity</CardTitle>
            <CardAction className="text-muted-foreground text-xs">
              Last 24 hours
            </CardAction>
            <div className="mt-1">
              <strong className="text-[28px] tracking-tight font-semibold">
                {num(events.length)}
              </strong>{' '}
              <span className="text-muted-foreground">
                events across {labs.length} labs
              </span>
            </div>
          </CardHeader>
          <CardContent className="sm:px-6">
            <ChartContainer
              className="h-44 aspect-auto w-full"
              config={{
                received: { label: 'Received', color: '#2b67e7' },
                released: { label: 'Released', color: '#24b5a1' },
                other: { label: 'Other events', color: '#b5ccff' },
              }}
            >
              <BarChart
                throttledEvents={[]}
                className="cursor-pointer"
                onClick={(s) => {
                  if (s.activeTooltipIndex != null) {
                    const i = Number(s.activeTooltipIndex)
                    const start = now - (24 - i) * hour
                    explore(
                      stamp(start) + ' – ' + hours[i].time,
                      recent.filter((r) =>
                        r.events.some(
                          (e) => e.when > start && e.when <= start + hour,
                        ),
                      ),
                    )
                  }
                }}
                data={hours}
                margin={{ left: -20, top: 8, right: 6 }}
              >
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis
                  dataKey="time"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={18}
                />
                <YAxis tickLine={false} axisLine={false} />
                <ChartTooltip content={<ChartTooltipContent />} />
                {['received', 'released', 'other'].map((k) => (
                  <Bar
                    key={k}
                    dataKey={k}
                    stackId="a"
                    fill={'var(--color-' + k + ')'}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ChartContainer>
            <div className="flex justify-center mt-3 text-xs gap-4 text-muted-foreground">
              {['Received', 'Released', 'Other events'].map((s, i) => (
                <span key={s} className="flex items-center gap-1.5">
                  <i
                    className={
                      'size-2 rounded-xs ' +
                      ['bg-[#2b67e7]', 'bg-[#24b5a1]', 'bg-[#b5ccff]'][i]
                    }
                  />
                  {s}
                </span>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="sm:px-6">
            <CardTitle>Record exceptions</CardTitle>
          </CardHeader>
          <CardContent className="sm:px-6">
            <div className="divide-y">
              {problems.map(([k, list]) => (
                <button
                  className="w-full py-4 flex gap-3 items-center text-left hover:text-primary"
                  key={k}
                  onClick={() => explore(k, list)}
                >
                  <div>
                    <p className="font-medium">{k}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {new Set(list.map((r) => r.lab)).size} labs affected
                    </p>
                  </div>
                  <Badge variant="warning-light" className="ml-auto">
                    {list.length}
                  </Badge>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              A sample can appear in multiple checks.
            </p>
          </CardContent>
        </Card>
      </div>
      <Card className="pb-0">
        <CardHeader className="sm:px-6">
          <CardTitle>Laboratory activity</CardTitle>
        </CardHeader>
        <CardContent className="px-0 overflow-auto">
          <table className="text-[13px] text-right w-full whitespace-nowrap">
            <thead className="text-muted-foreground bg-muted">
              <tr>
                {[
                  'Laboratory',
                  'Received · 24h',
                  'Open',
                  'Overdue',
                  'On hold',
                  'Last event',
                  '',
                ].map((k) => (
                  <th
                    key={k}
                    className="first:text-left first:pl-6 px-3 py-2 font-medium"
                  >
                    {k}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {labs.map((lab) => {
                const rows = data.filter((r) => r.lab === lab)
                const last = rows.reduce(
                  (t, r) => Math.max(t, r.events.at(-1)!.when),
                  0,
                )
                return (
                  <tr
                    key={lab}
                    className="border-t [&>td]:px-3 [&>td]:py-4 hover:bg-muted/60 cursor-pointer"
                    onClick={() => explore(lab, rows)}
                  >
                    <th className="text-left pl-6 font-medium">
                      <button>{lab}</button>
                    </th>
                    <td>
                      {rows.filter((r) => r.received > now - 24 * hour).length}
                    </td>
                    <td>{rows.filter(active).length}</td>
                    <td>{rows.filter(late).length}</td>
                    <td>{rows.filter(held).length}</td>
                    <td>{stamp(last)}</td>
                    <td>
                      <ChevronRight className="size-4" />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </>
  )
}
