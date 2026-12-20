import { useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query'
import {
  Boxes,
  ChevronRight,
  ChevronsUpDown,
  FlaskConical,
  House,
  Layers,
  Package,
  Palette,
  Plus,
  TestTubes,
  Users,
  Workflow,
  Bookmark,
  ArrowUpRight,
} from 'lucide-react'
import { Button } from '../components/ui/button'
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogDescription,
} from '../components/ui/dialog'
import { Workbench, RecordPanel } from './Workbench'
import { Queue } from './Queue'
import { NewSample } from './NewSample'
import {
  themes,
  seed,
  workflows,
  type RecordRow,
  type Theme,
  type Facet,
} from './model'
import './preview.css'

const client = new QueryClient()
const nav = {
  Home: House,
  Samples: TestTubes,
  Batches: Layers,
  Inventory: Package,
  Workflows: Workflow,
  Users,
}
type Page = keyof typeof nav
const saved = {
  'Needs review': { step: ['Review'] },
  'Intake queue': { step: ['Intake check'] },
  'Plasma samples': { type: ['Plasma'] },
}
const demo = seed()
const batches = workflows.map((w) =>
  demo.filter((s) => s.workflow === w).slice(0, 8),
)
function fromHash() {
  return (
    (Object.keys(themes) as Theme[]).find(
      (k) => k.toLowerCase() === location.hash.slice(1),
    ) ?? 'Iris'
  )
}
function App() {
  const [theme, setTheme] = useState(fromHash)
  useEffect(() => {
    const update = () => setTheme(fromHash())
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  const [admin, role] = useState(false)
  const [page, go] = useState<Page>(
    location.search.includes('samples') ? 'Samples' : 'Home',
  )
  const [revision, reset] = useState(0)
  const [scope, setScope] = useState<{
    name: string
    filters: Partial<Record<Facet, string[]>>
    batch?: RecordRow[]
  }>({ name: '', filters: {} })
  const [record, open] = useState<RecordRow>()
  const [add, create] = useState<string>()
  const [startId, start] = useState('')
  const { data } = useQuery({
    queryKey: ['demo'],
    queryFn: () => demo,
    initialData: demo,
    staleTime: Infinity,
  })
  function visit(
    p: Page,
    name = '',
    filters: typeof scope.filters = {},
    batch?: RecordRow[],
  ) {
    start('')
    go(p)
    reset((r) => r + 1)
    setScope({ name, filters, batch })
  }
  function updateSample(row: RecordRow) {
    client.setQueryData(
      ['demo'],
      data.map((item) => (item.id === row.id ? row : item)),
    )
  }
  const pages: Page[] = admin
    ? ['Home', 'Workflows', 'Users', 'Samples', 'Batches', 'Inventory']
    : ['Home', 'Samples', 'Batches', 'Inventory', 'Workflows']
  const index = {
    Workflows: workflows.map((w) => ({
      name: w + ' · v1',
      info: data.filter((s) => s.workflow === w).length + ' samples',
      action: () => visit('Samples', w, { workflow: [w] }),
    })),
    Batches: batches.map((b, i) => ({
      name: 'Batch 0' + (i + 1) + ' · ' + workflows[i],
      info: b.length + ' samples',
      action: () =>
        visit(
          'Samples',
          'Batch 0' + (i + 1),
          {},
          data.filter((r) => b.some((member) => member.id === r.id)),
        ),
    })),
    Inventory: [
      { name: 'Centrifuge · CF-02', info: 'Active' },
      { name: 'Microscope · MS-07', info: 'Active' },
      { name: 'Buffer · LOT-142', info: 'Inactive' },
    ],
    Users: [
      { name: 'Maya Chen', info: 'Lab user' },
      { name: 'Daniel Park', info: 'Admin' },
      { name: 'Alex Reed', info: 'Lab user' },
    ],
  }
  return (
    <>
      <header>
        <div className="previewLabel">
          <Palette />
          Design preview
        </div>
        <div className="themes">
          {Object.entries(themes).map(([name, color]) => (
            <a
              key={name}
              href={'#' + name.toLowerCase()}
              aria-current={theme === name}
            >
              <i style={{ background: color }} />
              {name}
            </a>
          ))}
        </div>
        <label className="role">
          <select
            aria-label="Preview role"
            value={admin ? 'Admin' : 'Lab user'}
            onChange={(e) => {
              role(e.target.value === 'Admin')
              visit('Home')
            }}
          >
            <option>Lab user</option>
            <option>Admin</option>
          </select>
          <ChevronsUpDown />
        </label>
      </header>
      <div className="shell">
        <aside>
          <div className="brand">
            <span>
              <FlaskConical />
            </span>
            OpenLIMS
          </div>
          <nav>
            <small>Workspace</small>
            {pages.map((p) => {
              const Icon = nav[p]
              return (
                <button
                  key={p}
                  aria-current={p === page}
                  onClick={() => visit(p)}
                >
                  <Icon />
                  {p}
                </button>
              )
            })}
          </nav>
          <nav className="saved">
            <small>Saved views</small>
            {Object.entries(saved).map(([s, f]) => (
              <button key={s} onClick={() => visit('Samples', s, f)}>
                <Bookmark />
                {s}
              </button>
            ))}
          </nav>
          <svg className="wave" viewBox="0 0 240 180" fill="none" aria-hidden>
            {Array.from({ length: 32 }, (_, i) => (
              <path
                key={i}
                stroke="currentColor"
                strokeWidth=".85"
                d={`M-5 ${20 + i * 4} C85 ${-40 + i * 10} 120 ${230 - i * 6} 245 ${80 + i * 2}`}
              />
            ))}
          </svg>
          <div className="account">
            <span>{admin ? 'DP' : 'MC'}</span>
            <div>
              {admin ? 'Daniel Park' : 'Maya Chen'}
              <small>{admin ? 'Admin' : 'Lab user'}</small>
            </div>
          </div>
        </aside>
        <main>
          <div className="crumb">
            <Boxes /> Central Lab <ChevronRight /> {page}
            <span>Demo data</span>
          </div>
          <div className="heading">
            <div>
              <h1>
                {page === 'Home'
                  ? admin
                    ? 'Lab oversight'
                    : 'Lab workbench'
                  : scope.batch
                    ? scope.name
                    : page}
              </h1>
              <p>
                {page === 'Samples'
                  ? 'Status totals · Charts show receipts over the last 7 days'
                  : {
                      Home: admin
                        ? 'Inspect samples and failure reasons with read-only access.'
                        : 'Find a sample or choose a task to get started.',
                      Workflows: 'Browse samples by workflow version',
                      Batches: 'Open a batch to inspect its members',
                      Inventory: 'Instruments and reagent lots',
                      Users: 'Workspace access',
                    }[page]}
              </p>
            </div>
            {!admin && (page === 'Samples' || page === 'Home') && (
              <Button onClick={() => create('')}>
                <Plus />
                New sample
              </Button>
            )}
          </div>
          {page === 'Home' ? (
            <>
              {admin && (
                <div className="adminShortcuts">
                  <Button variant="outline" onClick={() => visit('Workflows')}>
                    <Workflow />
                    Workflows · {workflows.length}
                  </Button>
                  <Button variant="outline" onClick={() => visit('Users')}>
                    <Users />
                    Users · {index.Users.length}
                  </Button>
                </div>
              )}
              <Workbench
                key={revision}
                startId={startId}
                data={data}
                admin={admin}
                register={create}
                showAll={() => visit('Samples')}
                update={updateSample}
              />
            </>
          ) : page === 'Samples' ? (
            <Queue
              key={revision}
              initial={scope.filters}
              data={scope.batch ?? data}
              open={open}
            />
          ) : (
            <section className="panel index">
              {index[page].map((item) =>
                'action' in item ? (
                  <button key={item.name} onClick={item.action}>
                    {item.name}
                    <b>{item.info}</b>
                    <ArrowUpRight />
                  </button>
                ) : (
                  <div key={item.name}>
                    {item.name}
                    <b>{item.info}</b>
                  </div>
                ),
              )}
            </section>
          )}
        </main>
      </div>
      {add !== undefined && (
        <NewSample
          initialId={add}
          data={data}
          close={() => create(undefined)}
          save={(r) => {
            client.setQueryData(['demo'], [r, ...data])
            create(undefined)
            visit('Home')
            start(r.id)
          }}
        />
      )}
      {record && (
        <Dialog open onOpenChange={() => open(undefined)}>
          <DialogContent className="bench sampleDialog">
            <DialogTitle className="sr-only">{record.id}</DialogTitle>
            <DialogDescription className="sr-only">
              Sample record and activity
            </DialogDescription>
            <RecordPanel
              key={record.id + record.step}
              r={record}
              admin={admin}
              save={(r) => {
                updateSample(r)
                open(r)
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
)
