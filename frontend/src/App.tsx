import { canSignOut } from './navigationGuard'
import { lazy, Suspense, useEffect, useState, useMemo } from 'react'
import {
  Link,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
  useSearch,
} from '@tanstack/react-router'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import {
  Activity,
  Building2,
  ChartNoAxesCombined,
  ChevronRight,
  CheckCircle2,
  CircleDashed,
  History,
  Inbox,
  Layers,
  LogOut,
  Microscope,
  Boxes,
  PanelLeft,
  RefreshCw,
  TestTubes,
  Webhook,
  Users as UsersIcon,
  Workflow as WorkflowIcon,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import {
  api,
  ApiError,
  errorMessage,
  roleNames,
  type Account,
  type Status,
} from './api'
import { GlobalSearch } from './GlobalSearch'

import { searchTarget, type Destination } from './search'
import { Brand } from './Brand'
import { WorkspaceContext, useWorkspace, positiveId } from './workspace'
import { Button } from './system/ui/button'
import { Avatar, AvatarFallback } from './system/ui/avatar'
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetDescription,
} from './system/ui/sheet'
import { statuses } from './SamplesFields'

const Inventory = lazy(() =>
  import('./Inventory').then((m) => ({ default: m.Inventory })),
)
const SignIn = lazy(() =>
  import('./SignIn').then((m) => ({ default: m.SignIn })),
)
const Integrations = lazy(() => import('./Integrations'))
const Users = lazy(() => import('./Users').then((m) => ({ default: m.Users })))
const WorkflowCatalog = lazy(() =>
  import('./Workflows').then((m) => ({ default: m.WorkflowCatalog })),
)
const Reporting = lazy(() =>
  import('./Reporting').then((m) => ({ default: m.Reporting })),
)
const sessionClient = new QueryClient()
const identity = ['session']
async function checkSession({ signal }: { signal: AbortSignal }) {
  try {
    return await api.me(signal)
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null
    throw e
  }
}
export function App() {
  return (
    <QueryClientProvider client={sessionClient}>
      <Gate />
    </QueryClientProvider>
  )
}
function Gate() {
  const location = useLocation()
  const navigate = useNavigate()
  const session = useQuery(
    {
      queryKey: identity,
      queryFn: checkSession,
      retry: false,
      refetchOnWindowFocus: 'always',
    },
    sessionClient,
  )
  function setUser(value: Account | null) {
    void sessionClient.cancelQueries({ queryKey: identity })
    sessionClient.setQueryData(identity, value)
  }
  useEffect(() => {
    function expired() {
      setUser(null)
    }
    window.addEventListener('openlims-session-ended', expired)
    return () => window.removeEventListener('openlims-session-ended', expired)
  }, [])
  const login = location.pathname === '/login'
  if (session.isPending) return <Loading />
  if (session.isError && !session.data)
    return (
      <main className="p-10" role="alert">
        {errorMessage(session.error)}{' '}
        <Button variant="link" onClick={() => session.refetch()}>
          Retry
        </Button>
      </main>
    )
  if (!session.data)
    return login ? (
      <Suspense fallback={<Loading />}>
        <SignIn onSignedIn={setUser} />
      </Suspense>
    ) : (
      <Navigate
        ignoreBlocker
        to="/login"
        search={location.pathname === '/' ? {} : { next: location.href }}
        replace
      />
    )
  if (login || location.pathname === '/')
    return <ReturnFromLogin user={session.data} />
  const user = session.data
  return (
    <Session
      key={user.id + ':' + user.role}
      user={user}
      signOut={async () => {
        await api.logout()
        setUser(null)
        void navigate({ to: '/login', replace: true, ignoreBlocker: true })
      }}
    />
  )
}
function ReturnFromLogin({ user }: { user: Account }) {
  const search = useSearch({ strict: false })
  const next = useLocation({ select: (l) => l.pathname === '/login' })
    ? search.next
    : undefined
  const navigate = useNavigate()
  useEffect(() => {
    if (next) void navigate({ href: next, replace: true })
    else
      void navigate({
        to: user.role === 'lab_user' ? '/samples' : '/overview',
        replace: true,
      })
  }, [navigate, next, user.role])
  return <Loading />
}
function Session({
  user,
  signOut,
}: {
  user: Account
  signOut: () => Promise<void>
}) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30000,
            retry: false,
            refetchOnWindowFocus: false,
          },
        },
      }),
  )
  useEffect(() => () => client.clear(), [client])
  return (
    <QueryClientProvider client={client}>
      <Workspace user={user} signOut={signOut} />
    </QueryClientProvider>
  )
}
function Loading() {
  return (
    <p className="p-8 text-muted-foreground" role="status">
      Loading workspace…
    </p>
  )
}
function Denied() {
  return (
    <p role="alert">
      This page isn’t available to your role.{' '}
      <Link to="/" className="text-primary">
        Go home
      </Link>
    </p>
  )
}
type NavItem = {
  to:
    | '/overview'
    | '/samples'
    | '/workflows'
    | '/integrations'
    | '/users'
    | '/audit-log'
    | '/instrument-runs'
    | '/batches'
    | '/inventory/instruments'
    | '/inventory/reagents'
  name: string
  icon: LucideIcon
  status?: Status
}
function Workspace({
  user,
  signOut,
}: {
  user: Account
  signOut: () => Promise<void>
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const [mobile, setMobile] = useState(false)
  const [collapsed, collapse] = useState(false)
  const [searchReset, resetSearch] = useState(0)
  const [refresh, tick] = useState(0)
  const [signingOut, exit] = useState(false)
  const [error, report] = useState('')
  const client = useQueryClient()
  const operator = user.role === 'lab_user',
    admin = user.role === 'admin'
  const samples = useQuery({
    queryKey: ['samples'],
    queryFn: ({ signal }) => api.samples(signal),
  })
  const workflows = useQuery({
    queryKey: ['workflows'],
    queryFn: ({ signal }) => api.workflows(signal),
  })
  const batches = useQuery({
    queryKey: ['batches'],
    queryFn: ({ signal }) => api.batches(signal),
  })
  const reload = () => {
    void client.invalidateQueries({ queryKey: ['sample'] })
    void samples.refetch()
    void workflows.refetch()
    void batches.refetch()
    void sessionClient.invalidateQueries({ queryKey: identity })
    tick((i) => i + 1)
  }
  function destination({ kind, id }: Destination) {
    const url = {
      sample: '/samples/',
      workflow: '/workflows/',
      batch: '/batches/',
      user: '/users/',
      instrument: '/inventory/instruments/',
      reagent: '/inventory/reagents/',
    }[kind]
    if (kind === 'sample') resetSearch((n) => n + 1)
    reload()
    void navigate({ href: url + id })
  }
  const links: NavItem[] = [
    {
      to: '/overview',
      name: admin ? 'System overview' : operator ? 'Overview' : 'Performance',
      icon: admin ? Activity : ChartNoAxesCombined,
    },
    {
      to: '/samples',
      name: operator ? 'Worklist' : 'Samples',
      icon: TestTubes,
    },
    { to: '/batches', name: 'Batches', icon: Layers },
    { to: '/workflows', name: 'Workflows', icon: WorkflowIcon },
  ]
  if (operator) links.unshift(...links.splice(1, 1))
  const resources: NavItem[] = [
    { to: '/instrument-runs', name: 'Instrument runs', icon: Activity },
    { to: '/inventory/instruments', name: 'Instruments', icon: Microscope },
    { to: '/inventory/reagents', name: 'Reagent lots', icon: Boxes },
  ]
  if (admin) resources.push({ to: '/integrations', name: 'Integrations', icon: Webhook })
  if (admin) resources.push({ to: '/users', name: 'Users', icon: UsersIcon })
  if (!operator)
    resources.push({ to: '/audit-log', name: 'Audit log', icon: History })
  const icons = {
    unassigned: Inbox,
    'in-progress': CircleDashed,
    completed: CheckCircle2,
    failed: XCircle,
  }
  const queues: NavItem[] = (Object.keys(statuses) as Status[]).map(
    (status) => ({
      to: '/samples',
      name: statuses[status],
      status,
      icon: icons[status],
    }),
  )
  const sections = [
    { name: 'Workspace', links },
    { name: 'Resources', links: resources },
    { name: 'Queues', links: queues },
  ]
  const current = [...links, ...resources].find(
    (l) =>
      location.pathname === l.to || location.pathname.startsWith(l.to + '/'),
  )
  const title = current?.name ?? 'Workspace'
  useEffect(() => {
    document.title = title + ' · OpenLIMS'
    setMobile(false)
  }, [title, location.pathname])
  const sidebar = (
    <>
      <Link to="/" className="flex items-center px-5 h-16 shrink-0">
        <Brand />
      </Link>
      <nav aria-label="Lab workspace" className="px-3 pb-6 space-y-6 mt-4">
        {sections.map((group) => (
          <div key={group.name}>
            <p className="text-xs font-medium text-muted-foreground px-3 mb-2">
              {group.name}
            </p>
            <div className="space-y-0.5">
              {group.links.map(({ to, name, status, icon: Icon }) => {
                const active =
                  current?.to === to &&
                  (to !== '/samples' || location.search.status === status)
                return (
                  <Button
                    key={name}
                    asChild
                    variant="ghost"
                    className="w-full h-9 gap-3 justify-start font-[475] text-[#414753] data-[selected=true]:bg-[#e7efff] data-[selected=true]:text-[#194fc0]"
                  >
                    <Link
                      to={to}
                      search={status ? { status } : {}}
                      activeProps={{
                        'aria-current': active ? 'page' : undefined,
                      }}
                      data-selected={active}
                      onClick={() => setMobile(false)}
                    >
                      <Icon className="size-[17px]" />
                      {name}
                      {status && (
                        <span className="ml-auto text-xs tabular-nums">
                          {samples.data?.filter((r) => r.status === status)
                            .length ?? '—'}
                        </span>
                      )}
                    </Link>
                  </Button>
                )
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="mt-auto mx-4 py-4 border-t flex items-center gap-3">
        <Avatar>
          <AvatarFallback className="bg-[#dce6fa] text-xs text-blue-900">
            {user.name
              .split(/\s+/)
              .slice(0, 2)
              .map((n) => n[0])
              .join('')
              .toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="truncate font-medium text-[13px]">{user.name}</p>
          <p className="text-xs text-muted-foreground">
            {roleNames[user.role]}
          </p>
        </div>
      </div>
    </>
  )
  const independent =
    location.pathname.startsWith('/inventory') ||
    location.pathname.startsWith('/integrations') ||
    location.pathname.startsWith('/users')
  const failure = independent
    ? null
    : location.pathname.startsWith('/workflows')
      ? workflows.error
      : (samples.error ?? workflows.error)
  const pending =
    !independent &&
    (workflows.isPending ||
      (!location.pathname.startsWith('/workflows') && samples.isPending))
  return (
    <WorkspaceContext.Provider
      value={{
        user,
        searchReset,
        samples: samples.data ?? [],
        workflows: workflows.data ?? [],
        batches: batches.data ?? [],
        batchError: batches.isError,
        batchesPending: batches.isPending,
        refresh,
        reload,
      }}
    >
      <div className="min-h-dvh md:flex">
        {!collapsed && (
          <aside className="hidden md:flex sticky top-0 h-dvh overflow-auto w-[224px] bg-[#f8f9fb] border-r flex-col shrink-0">
            {sidebar}
          </aside>
        )}
        <Sheet open={mobile} onOpenChange={setMobile}>
          <SheetContent
            side="left"
            className="gap-0 bg-[#f8f9fb] overflow-auto data-[side=left]:w-[242px]"
          >
            <SheetTitle className="sr-only">Workspace</SheetTitle>
            <SheetDescription className="sr-only">Navigation</SheetDescription>
            {sidebar}
          </SheetContent>
        </Sheet>
        <div className="flex-1 min-w-0">
          <header className="flex h-15 items-center border-b px-3 sm:px-6 gap-2.5 text-[13px]">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Toggle navigation"
              onClick={() =>
                window.innerWidth < 768 ? setMobile(true) : collapse(!collapsed)
              }
            >
              <PanelLeft />
            </Button>
            <span className="h-4 border-l mr-1" />
            <Building2 className="size-4 text-muted-foreground hidden sm:block" />
            <span className="font-medium hidden sm:inline">Laboratory</span>
            <ChevronRight className="size-3.5 text-muted-foreground hidden sm:block" />
            <span className="truncate text-muted-foreground">{title}</span>
            <div className="ml-auto" />
            <GlobalSearch
              admin={admin}
              disabled={signingOut}
              onSelect={destination}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Refresh workspace"
              title="Refresh workspace"
              onClick={reload}
            >
              <RefreshCw
                className={
                  samples.isFetching || workflows.isFetching
                    ? 'animate-spin'
                    : ''
                }
              />
            </Button>
            <Button
              variant="ghost"
              aria-label="Sign out"
              disabled={signingOut}
              onClick={async () => {
                if (!canSignOut()) return
                exit(true)
                try {
                  await signOut()
                } catch (e) {
                  report(errorMessage(e))
                  exit(false)
                }
              }}
            >
              <LogOut />
              <span className="hidden sm:inline text-[13px]">Sign out</span>
            </Button>
          </header>
          <main className="mx-auto max-w-[1550px] px-4 sm:px-7 lg:px-9 py-6 sm:py-8 space-y-6">
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            {failure && (
              <p role="alert" className="text-destructive">
                {errorMessage(failure)}{' '}
                <Button variant="link" onClick={reload}>
                  Retry
                </Button>
              </p>
            )}
            {batches.isError && !independent && (
              <p role="alert">
                Batch data unavailable.{' '}
                <Button variant="link" onClick={reload}>
                  Retry
                </Button>
              </p>
            )}
            {pending ? (
              <Loading />
            ) : failure && (!samples.data || !workflows.data) ? null : (
              <Suspense fallback={<Loading />}>
                <Outlet />
              </Suspense>
            )}
          </main>
        </div>
      </div>
    </WorkspaceContext.Provider>
  )
}

export function ReportsPage() {
  const {
    user,
    samples,
    workflows,
    batches,
    refresh,
    batchesPending,
    batchError,
  } = useWorkspace()
  const navigate = useNavigate()
  const audit = useLocation({ select: (l) => l.pathname === '/audit-log' })
  const { days = 14, metric } = useSearch({ strict: false })
  if (audit && user.role === 'lab_user') return <Denied />
  return (
    <Reporting
      {...{
        user,
        samples,
        workflows,
        batches,
        refresh,
        batchesPending,
        batchError,
        days,
      }}
      mode={audit ? 'audit' : 'overview'}
      setDays={(n) =>
        navigate({ to: '/overview', search: { days: n, metric } })
      }
      openSamples={(filter) => navigate({ to: '/samples', search: filter })}
      openSample={(id) =>
        navigate({ to: '/samples/$sampleId', params: { sampleId: String(id) } })
      }
      navigate={(href) => navigate({ href })}
    />
  )
}
export function WorkflowPage() {
  const { user, workflows, reload } = useWorkspace()
  const id = useParams({ strict: false }).id
  const navigate = useNavigate()
  const path = useLocation({ select: (l) => l.pathname })
  const mode = path.endsWith('/new')
    ? 'new'
    : path.endsWith('/requirements')
      ? 'requirements'
      : path.endsWith('/edit')
        ? 'edit'
        : id
          ? 'diagram'
          : 'catalog'
  return (
    <WorkflowCatalog
      canEdit={user.role === 'admin'}
      workflows={workflows}
      workflowId={positiveId(id)}
      mode={mode}
      onRefresh={reload}
      navigate={(next, w) =>
        navigate({
          href:
            next === 'catalog'
              ? '/workflows'
              : next === 'new'
                ? '/workflows/new'
                : '/workflows/' + w + (next === 'diagram' ? '' : '/' + next),
        })
      }
    />
  )
}
export function IntegrationsPage() {
  const { user } = useWorkspace()
  return user.role === 'admin' ? <Integrations /> : <Denied />
}

export function AccountsPage() {
  const { user, refresh } = useWorkspace()
  const id = positiveId(useParams({ strict: false }).userId)
  const target = useMemo(
    () => (id ? searchTarget({ kind: 'user', id }) : undefined),
    [id],
  )
  if (user.role !== 'admin') return <Denied />
  return <Users key={refresh} currentUser={user} target={target} />
}
export function InventoryPage() {
  const { user, refresh } = useWorkspace()
  const { instrumentId, lotId } = useParams({ strict: false })
  const path = useLocation({ select: (l) => l.pathname })
  const kind = path.includes('/reagents') ? 'reagent' : 'instrument'
  const id = positiveId(instrumentId ?? lotId)
  const target = useMemo(
    () => (id ? searchTarget({ kind, id }) : undefined),
    [id, kind],
  )
  if (path === '/inventory')
    return <Navigate to="/inventory/instruments" replace />
  return (
    <Inventory
      recordId={instrumentId ?? lotId}
      key={kind + refresh}
      kind={kind}
      canRegister={user.role === 'lab_user'}
      target={target}
    />
  )
}
