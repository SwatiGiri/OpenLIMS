import {
  createRootRoute,
  lazyRouteComponent,
  createRoute,
  createRouter,
  Link,
} from '@tanstack/react-router'
import {
  App,
  ReportsPage,
  WorkflowPage,
  InventoryPage,
  AccountsPage,
  IntegrationsPage,
} from './App'
import { validateSampleSearch, validDate } from './sampleFilters'
import { BatchIndex } from './Batches'

function NotFound() {
  return (
    <div className="mx-auto max-w-xl p-12">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <Link className="text-primary" to="/">
        Return to the workspace
      </Link>
    </div>
  )
}
const root = createRootRoute({ component: App, notFoundComponent: NotFound })
const child = () => root
const login = createRoute({
  getParentRoute: child,
  path: 'login',
  validateSearch: (raw): { next?: string } => ({
    next:
      typeof raw.next === 'string' &&
      /^\/(samples|batches|workflows|overview|audit-log|inventory|users|integrations|instrument-runs)([/?]|$)/.test(
        raw.next,
      )
        ? raw.next
        : undefined,
  }),
})
const home = createRoute({ getParentRoute: child, path: '/' })
const overview = createRoute({
  getParentRoute: child,
  path: 'overview',
  component: ReportsPage,
  validateSearch: (raw): { days?: number; metric?: number } => ({
    metric:
      typeof raw.metric === 'number' && [0, 1, 2, 3].includes(raw.metric)
        ? raw.metric
        : undefined,
    days: raw.days === 7 || raw.days === 30 ? raw.days : undefined,
  }),
})
const audit = createRoute({
  getParentRoute: child,
  path: 'audit-log',
  component: ReportsPage,
  validateSearch: (raw): { page?: number; date?: string } => ({
    page:
      typeof raw.page === 'number' &&
      Number.isSafeInteger(raw.page) &&
      raw.page > 0
        ? raw.page
        : undefined,
    date: validDate(raw.date),
  }),
})
const batches = createRoute({
  getParentRoute: child,
  path: 'batches',
  component: BatchIndex,
})
// The persistent layout owns the grid. Opening a sheet must not reset selection.
const records = createRoute({
  getParentRoute: child,
  id: 'records',
  component: lazyRouteComponent(() => import('./SamplePage'), 'SamplePage'),
  validateSearch: validateSampleSearch,
})
const sampleRoute = <T extends string>(path: T) =>
  createRoute({ getParentRoute: () => records, path })
const workflows = createRoute({
  getParentRoute: child,
  path: 'workflows',
  component: WorkflowPage,
})
const workflowRoute = <T extends string>(path: T) =>
  createRoute({ getParentRoute: () => workflows, path })
const instrumentRuns = createRoute({
  getParentRoute: child,
  path: 'instrument-runs',
  component: lazyRouteComponent(() => import('./InstrumentRuns')),
})
const integrations = createRoute({
  getParentRoute: child,
  path: 'integrations',
  component: IntegrationsPage,
})
const users = createRoute({
  getParentRoute: child,
  path: 'users',
  component: AccountsPage,
})
const account = createRoute({ getParentRoute: () => users, path: '$userId' })
const inventory = createRoute({
  getParentRoute: child,
  path: 'inventory',
  component: InventoryPage,
})
const inventoryRoute = <T extends string>(path: T) =>
  createRoute({ getParentRoute: () => inventory, path })
const routeTree = root.addChildren([
  login,
  home,
  overview,
  audit,
  batches,
  records.addChildren([
    sampleRoute('samples'),
    sampleRoute('samples/new'),
    sampleRoute('samples/import'),
    sampleRoute('samples/$sampleId'),
    sampleRoute('batches/$batchId'),
    sampleRoute('batches/$batchId/samples/$sampleId'),
  ]),
  workflows.addChildren([
    workflowRoute('new'),
    workflowRoute('$id'),
    workflowRoute('$id/edit'),
    workflowRoute('$id/requirements'),
  ]),
  integrations,
  instrumentRuns,
  users.addChildren([account]),
  inventory.addChildren([
    inventoryRoute('instruments'),
    inventoryRoute('reagents'),
    inventoryRoute('instruments/$instrumentId'),
    inventoryRoute('reagents/$lotId'),
  ]),
])
export const router = createRouter({
  routeTree,
  scrollRestoration: true,
  defaultErrorComponent: ({ reset }) => (
    <div className="p-8" role="alert">
      This page could not be loaded.{' '}
      <button className="text-primary" onClick={reset}>
        Retry
      </button>{' '}
      · <a href="/">Home</a>
    </div>
  ),
})
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
