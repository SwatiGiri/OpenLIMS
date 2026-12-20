import { useMemo, useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query'
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  Building2,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  History,
  Inbox,
  Layers,
  Microscope,
  PanelLeft,
  PauseCircle,
  Plus,
  Search,
  TestTubes,
  Users,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Button } from './ui/button'
import { Avatar, AvatarFallback } from './ui/avatar'
import { Badge } from './ui/badge'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from './ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from './ui/dialog'
import { Input } from './ui/input'
import { Tabs, TabsTrigger, TabsList } from './ui/tabs'
import { SystemOverview } from './System'
import { Performance } from './Performance'
import { Register } from './Register'
import { RecordSheet, Receive } from './Record'
import {
  roles,
  labs,
  generate,
  num,
  active,
  held,
  late,
  review,
  stamp,
  now,
  type Role,
  type Sample,
} from './model'
import './system.css'

const client = new QueryClient()
const demo = generate()
const profiles = {
  'Lab user': 'Maya Chen',
  'Lab manager': 'Elena Park',
  'System admin': 'Sam Rivera',
}
const starts = {
  'Lab user': 'Worklist',
  'Lab manager': 'Performance',
  'System admin': 'System overview',
}
const icons: Record<string, LucideIcon> = {
  'System overview': Activity,
  Performance: ChartNoAxesCombined,
  Worklist: Inbox,
  Samples: TestTubes,
  Batches: Layers,
  Workflows: Workflow,
  Instruments: Microscope,
  'Reagent lots': Boxes,
  Team: Users,
  Laboratories: Building2,
  'Audit log': History,
  'On hold': PauseCircle,
  Overdue: Clock3,
  'Awaiting review': ClipboardCheck,
}
const directories = {
  Batches: 'batch',
  Instruments: 'instrument',
  'Reagent lots': 'lot',
  Workflows: 'assay',
  Team: 'owner',
  Laboratories: 'lab',
} as const
const queues: Record<string, (s: Sample) => boolean> = {
  'On hold': held,
  'Awaiting review': review,
  Overdue: late,
}
const views: Record<string, (s: Sample) => boolean> = {
  'My work': (r) => active(r) && r.owner === 'Maya Chen',
  'All open': active,
  Received: (r) => r.stage === 'Received',
  Processing: (r) => r.stage === 'Processing',
  Review: review,
}
function directory(
  rows: Sample[],
  key: (typeof directories)[keyof typeof directories],
) {
  const groups = new Map<string, Sample[]>()
  for (const row of rows) {
    const group = groups.get(row[key]) ?? []
    group.push(row)
    groups.set(row[key], group)
  }
  return [...groups]
}
function App() {
  const [role, setRole] = useState<Role>(() =>
    location.hash === '#admin'
      ? 'System admin'
      : location.hash === '#bench'
        ? 'Lab user'
        : 'Lab manager',
  )
  const admin = role === 'System admin',
    lab = role === 'Lab user'
  const [page, setPage] = useState(starts[role])
  const [view, tab] = useState('My work')
  const [collapsed, collapse] = useState(false)
  const [mobile, menu] = useState(false)
  const [days, setDays] = useState(14)
  const [metric, select] = useState(0)
  const [find, finding] = useState(false)
  const [term, search] = useState('')
  const [focus, show] = useState('')
  const [add, create] = useState(false)
  const [selected, open] = useState('')
  const [history, stack] = useState<{ name: string; ids: Set<string> }[]>([])
  const branch = history.at(-1)
  const { data: all } = useQuery({
    queryKey: ['lab'],
    initialData: demo,
    queryFn: () => demo,
    staleTime: Infinity,
  })
  const data = useMemo(
    () => (admin ? all : all.filter((r) => r.lab === labs[0])),
    [admin, all],
  )
  useEffect(() => {
    function changeRole() {
      const r =
        location.hash === '#admin'
          ? 'System admin'
          : location.hash === '#bench'
            ? 'Lab user'
            : 'Lab manager'
      setRole(r)
      visit(starts[r])
      tab('My work')
      select(0)
      create(false)
      finding(false)
    }
    window.addEventListener('hashchange', changeRole)
    return () => window.removeEventListener('hashchange', changeRole)
  }, [])
  const byId = useMemo(() => new Map(data.map((r) => [r.id, r])), [data])
  const record = byId.get(selected)
  const scope = admin ? 'All laboratories' : labs[0]
  function visit(p: string) {
    menu(false)
    stack([])
    setPage(p)
    show('')
    open('')
    window.scrollTo(0, 0)
  }
  function explore(name: string, rows: Sample[]) {
    stack((h) => [...h, { name, ids: new Set(rows.map((r) => r.id)) }])
    finding(false)
    window.scrollTo(0, 0)
  }
  function save(s: Sample) {
    client.setQueryData(
      ['lab'],
      all.some((r) => r.id === s.id)
        ? all.map((r) => (r.id === s.id ? s : r))
        : [s, ...all],
    )
    open(s.id)
    create(false)
  }
  function lookup() {
    search('')
    finding(true)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k' &&
        !document.querySelector('[role=dialog]')
      ) {
        e.preventDefault()
        lookup()
      }
      if (e.key === 'Escape') menu(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const rail = [
    ['Workspace', [starts[role], 'Samples', 'Batches', 'Workflows']],
    [
      'Resources',
      [
        ...(admin ? ['Laboratories'] : []),
        'Instruments',
        'Reagent lots',
        ...(!lab ? ['Team', 'Audit log'] : []),
      ],
    ],
    ['Queues', ['Awaiting review', 'On hold', 'Overdue']],
  ] as const
  const key = directories[page as keyof typeof directories]
  const work = page === 'Worklist' && !branch
  const rows = branch
    ? Array.from(branch.ids, (id) => byId.get(id)).filter(
        (r): r is Sample => !!r,
      )
    : work
      ? data.filter(views[view]).sort((a, b) => a.due - b.due)
      : queues[page]
        ? data.filter(queues[page]).sort((a, b) => a.due - b.due)
        : data
  const matches = data.filter((r) =>
    [r.id, r.batch, r.lot, r.instrument, r.owner, r.assay, r.lab]
      .join(' ')
      .toLowerCase()
      .includes(term.toLowerCase().trim()),
  )
  const heading = branch?.name ?? page
  const home = page === starts[role] && !lab && !branch
  const audit = page === 'Audit log'
  const searchField = (
    <div className="relative max-w-sm">
      <Search className="size-4 left-2.5 top-2 absolute text-muted-foreground" />
      <Input
        aria-label={'Filter ' + page}
        placeholder={'Search ' + page.toLowerCase() + '…'}
        value={focus}
        onChange={(e) => show(e.target.value)}
        className="pl-8"
      />
    </div>
  )
  return (
    <div className="min-h-screen md:flex">
      {mobile && (
        <button
          className="fixed inset-0 z-30 bg-black/30 md:hidden"
          aria-label="Close navigation"
          onClick={() => menu(false)}
        />
      )}
      <aside
        className={
          'fixed top-0 left-0 z-40 h-dvh overflow-auto w-[224px] bg-[#f8f9fb] border-r flex-col shrink-0 ' +
          (mobile ? 'flex ' : 'hidden ') +
          (collapsed ? 'md:hidden' : 'md:sticky md:flex')
        }
      >
        <div className="flex items-center gap-2.5 px-5 h-16 shrink-0">
          <svg width="27" height="29" viewBox="0 0 28 30" aria-hidden>
            <path d="M14 1 27 8 14 15 1 8Z" fill="#2868ef" />
            <path d="m1 11 11.5 6.2V29L1 22.6Z" fill="#173593" />
            <path d="M27 11 15.5 17.2V29L27 22.6Z" fill="#6497fc" />
          </svg>
          <span className="text-[19px] font-semibold tracking-[-.05em]">
            OpenLIMS
          </span>
          <Button
            size="icon-sm"
            variant="ghost"
            className="ml-auto md:hidden"
            aria-label="Close"
            onClick={() => menu(false)}
          >
            <X />
          </Button>
        </div>
        <nav className="px-3 pb-6 space-y-6 mt-4">
          {rail.map(([group, pages]) => (
            <div key={group}>
              <p className="text-xs font-medium text-muted-foreground px-3 mb-2">
                {group}
              </p>
              <div className="space-y-0.5">
                {pages.map((p) => {
                  const Icon = icons[p]
                  return (
                    <Button
                      key={p}
                      variant="ghost"
                      aria-current={page === p ? 'page' : undefined}
                      onClick={() => visit(p)}
                      className="w-full h-9 gap-3 justify-start font-[475] text-[#414753] aria-[current=page]:bg-[#e7efff] aria-[current=page]:text-[#194fc0]"
                    >
                      <Icon className="size-[17px]" />
                      {p}
                      {queues[p] && (
                        <span className="ml-auto text-xs tabular-nums">
                          {data.filter(queues[p]).length}
                        </span>
                      )}
                    </Button>
                  )
                })}
              </div>
            </div>
          ))}
        </nav>
        <div className="mt-auto mx-4 py-4 border-t flex items-center gap-3">
          <Avatar>
            <AvatarFallback className="bg-[#dce6fa] font-medium text-blue-900 text-xs">
              {profiles[role]
                .split(' ')
                .map((n) => n[0])
                .join('')}
            </AvatarFallback>
          </Avatar>
          <div>
            <div className="text-[13px] font-medium">{profiles[role]}</div>
            <div className="text-xs text-muted-foreground">{role}</div>
          </div>
        </div>
      </aside>
      <div className="flex-1 min-w-0">
        <header className="flex h-15 items-center border-b px-3 sm:px-6 gap-2.5 text-[13px]">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle navigation"
            onClick={() =>
              window.innerWidth < 768 ? menu(!mobile) : collapse(!collapsed)
            }
          >
            <PanelLeft />
          </Button>
          <span className="h-4 border-l mr-1" />
          <Building2 className="size-4 text-muted-foreground" />
          <span className="font-medium truncate">{scope}</span>
          <ChevronRight className="size-3.5 text-muted-foreground hidden lg:block" />
          <span className="text-muted-foreground hidden lg:block">{page}</span>
          <Button
            variant="outline"
            aria-label="Search records"
            onClick={lookup}
            className="ml-auto text-muted-foreground font-normal sm:w-52 justify-start"
          >
            <Search />
            <span className="max-sm:hidden text-[13px]">Search records</span>
            <kbd className="max-sm:hidden ml-auto text-xs">⌘ K</kbd>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="text-[13px]">
                <span className="hidden lg:inline text-muted-foreground font-normal">
                  View as
                </span>
                {role}
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel>Preview role</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {roles.map((r) => (
                <DropdownMenuItem
                  key={r}
                  onSelect={() => {
                    setRole(r)
                    visit(starts[r])
                    tab('My work')
                    select(0)
                    window.history.replaceState(
                      null,
                      '',
                      location.href.split('#')[0] +
                        (r === 'Lab user'
                          ? '#bench'
                          : r === 'System admin'
                            ? '#admin'
                            : '#manager'),
                    )
                  }}
                >
                  {r}
                  {r === role && <Check className="ml-auto" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <main className="mx-auto max-w-[1550px] px-4 sm:px-7 lg:px-9 py-6 sm:py-8 space-y-6">
          {home ? (
            admin ? (
              <SystemOverview
                data={data}
                explore={explore}
                audit={() => visit('Audit log')}
              />
            ) : (
              <Performance
                {...{ data, explore, days, setDays, metric, select }}
              />
            )
          ) : (
            <>
              {branch && (
                <Button
                  variant="link"
                  className="px-0"
                  onClick={() => stack((h) => h.slice(0, -1))}
                >
                  <ArrowLeft />
                  {history.at(-2)?.name ?? page}
                </Button>
              )}
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-[26px] font-semibold tracking-tight">
                  {heading}
                </h1>
                {(!key || branch) && (!audit || branch) && (
                  <Badge variant="secondary">{num(rows.length)}</Badge>
                )}
                {lab && (
                  <Button className="ml-auto" onClick={() => create(true)}>
                    <Plus />
                    Receive sample
                  </Button>
                )}
              </div>
              {work && (
                <div className="overflow-auto border-b">
                  <Tabs value={view} onValueChange={tab}>
                    <TabsList variant="line">
                      {Object.keys(views).map((v) => (
                        <TabsTrigger key={v} value={v}>
                          {v}
                          <span className="text-muted-foreground text-xs ml-1">
                            {data.filter(views[v]).length}
                          </span>
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                </div>
              )}
              {key && !branch ? (
                <>
                  {searchField}
                  <Directory
                    data={data}
                    field={key}
                    explore={explore}
                    query={focus}
                  />
                </>
              ) : audit && !branch ? (
                <>
                  {searchField}
                  <Audit key="log" data={data} query={focus} open={open} />
                </>
              ) : (
                <Register
                  key={heading + view + role}
                  rows={rows}
                  work={work}
                  admin={admin}
                  open={(r) => open(r.id)}
                />
              )}
            </>
          )}
          {home && admin && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">
                  Recent system activity
                </h2>
                <Button variant="link" onClick={() => visit('Audit log')}>
                  Audit log <ArrowRight />
                </Button>
              </div>
              <Audit data={data} query="" open={open} brief />
            </div>
          )}
          <footer className="text-xs text-muted-foreground pb-2">
            Synthetic data · {stamp(now)} · 2026 · Changes reset on reload
          </footer>
        </main>
      </div>
      <Dialog open={find} onOpenChange={finding}>
        <DialogContent>
          <DialogTitle>Search records</DialogTitle>
          <DialogDescription>
            {scope} · Samples, batches, workflows, equipment and lots
          </DialogDescription>
          <Input
            placeholder="Scan an ID or type a name…"
            value={term}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches.length === 1) {
                open(matches[0].id)
                finding(false)
              }
            }}
          />
          <div className="max-h-[45vh] overflow-auto divide-y">
            {matches.slice(0, 8).map((r) => (
              <button
                key={r.id}
                className="flex w-full items-center gap-3 text-left py-3 hover:text-primary"
                onClick={() => {
                  open(r.id)
                  finding(false)
                }}
              >
                <TestTubes className="size-4" />
                <span className="font-medium">{r.id}</span>
                <span className="text-muted-foreground">{r.assay}</span>
                <ChevronRight className="ml-auto size-4" />
              </button>
            ))}
          </div>
          {matches.length ? (
            <Button
              variant="outline"
              onClick={() => explore(term || 'All samples', matches)}
            >
              View all {num(matches.length)} matches
            </Button>
          ) : (
            <p>No matching records</p>
          )}
        </DialogContent>
      </Dialog>
      {record && (
        <RecordSheet
          sample={record}
          data={data}
          edit={lab}
          close={() => open('')}
          save={save}
          explore={explore}
        />
      )}
      {add && lab && (
        <Receive data={all} close={() => create(false)} save={save} />
      )}
    </div>
  )
}
function Directory({
  data,
  field,
  explore,
  query,
}: {
  data: Sample[]
  field: (typeof directories)[keyof typeof directories]
  explore: (name: string, rows: Sample[]) => void
  query: string
}) {
  const found = directory(data, field).filter(([n]) =>
    n.toLowerCase().includes(query.toLowerCase()),
  )
  const [count, more] = useState(30)
  return (
    <div className="border rounded-xl divide-y">
      {found.slice(0, count).map(([name, rows]) => (
        <button
          key={name}
          onClick={() => explore(name, rows)}
          className="w-full flex flex-wrap items-center py-4 px-5 gap-3 text-left hover:bg-muted/60"
        >
          <span className="font-medium mr-auto">{name}</span>
          <span className="text-muted-foreground text-[13px]">
            {rows.filter(active).length} open · {num(rows.length)} samples
          </span>
          <ArrowUpRight className="size-4 text-muted-foreground" />
        </button>
      ))}
      {!found.length && <p className="p-5">No matches</p>}
      {found.length > count && (
        <Button variant="link" onClick={() => more(count + 30)}>
          Show more
        </Button>
      )}
    </div>
  )
}
function Audit({
  data,
  open,
  query,
  brief,
}: {
  data: Sample[]
  open: (id: string) => void
  query: string
  brief?: boolean
}) {
  const [limit, more] = useState(brief ? 5 : 20)
  const events = useMemo(
    () =>
      data
        .flatMap((r) =>
          r.events
            .slice()
            .reverse()
            .map((e) => ({ ...e, id: r.id, lab: r.lab })),
        )
        .filter((e) =>
          [e.id, e.who, e.what, e.lab, e.note]
            .join(' ')
            .toLowerCase()
            .includes(query.toLowerCase()),
        )
        .sort((a, b) => b.when - a.when),
    [data, query],
  )
  return (
    <div className="divide-y rounded-xl border">
      {events.slice(0, limit).map((e, i) => (
        <button
          key={i}
          onClick={() => open(e.id)}
          className="w-full hover:bg-muted grid text-left gap-2 items-center px-4 py-3 grid-cols-2 lg:grid-cols-[1fr_1.4fr_1fr_1fr_1fr] text-[13px]"
        >
          <span className="font-medium text-primary">{e.id}</span>
          <span>{e.what}</span>
          <span>{e.lab}</span>
          <span>{e.who}</span>
          <span className="text-muted-foreground">{stamp(e.when)}</span>
        </button>
      ))}
      {!events.length && <p className="p-4">No events found</p>}
      {!brief && limit < events.length && (
        <Button variant="link" onClick={() => more(limit + 20)}>
          Show more
        </Button>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
)
