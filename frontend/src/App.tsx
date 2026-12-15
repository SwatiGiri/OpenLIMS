import {
  CheckCircle2, ChevronRight, CircleDashed, FlaskConical, GitBranch, Inbox, Layers3, LogOut, Package, Plus, UsersRound, XCircle,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { ApiError, api, errorMessage, latestWorkflows, roleNames } from './api'
import type { Account, Batch, Sample, SampleDetail, Status, Workflow } from './api'
import { NewSampleDialog, SampleList, SampleRecord, statuses } from './Samples'

import { BatchFilters, CreateBatchDialog, stepKey } from './Batches'
import { BulkDialog } from './BulkDialog'
import { Inventory } from './Inventory'
import { Brand, SignIn } from './SignIn'
import { Users } from './Users'

const WorkflowCatalog = lazy(() => import('./Workflows').then(({ WorkflowCatalog }) => ({ default: WorkflowCatalog })))

const queues = [
  { id: 'all', label: 'All samples', icon: Layers3 },
  { id: 'unassigned', label: 'Unassigned', icon: Inbox },
  { id: 'in-progress', label: 'In progress', icon: CircleDashed },
  { id: 'completed', label: 'Completed', icon: CheckCircle2 },
  { id: 'failed', label: 'Failed', icon: XCircle },
] as const

type View = 'all' | Status | 'workflows' | 'inventory' | 'users'

export function App() {
  const [user, setUser] = useState<Account | null>(null)
  const [checking, setChecking] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [signingOut, setSigningOut] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const endSession = () => setUser(null)
    window.addEventListener('openlims-session-ended', endSession)
    api.me(controller.signal)
      .then((account) => { if (!controller.signal.aborted) setUser(account) })
      .catch((error) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) setUser(null)
        else setError(errorMessage(error))
      })
      .finally(() => { if (!controller.signal.aborted) setChecking(false) })
    return () => {
      controller.abort()
      window.removeEventListener('openlims-session-ended', endSession)
    }
  }, [retry])

  async function logout() {
    setSigningOut(true)
    setError('')
    try {
      await api.logout()
      setUser(null)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setSigningOut(false)
    }
  }

  if (checking) return <main className="sign-in" role="status">Checking your session…</main>
  if (!user && error) return (
    <main className="sign-in">
      <div className="notice error" role="alert">{error}<button type="button" className="text-button" onClick={() => {
        setError('')
        setChecking(true)
        setRetry((count) => count + 1)
      }}>Retry</button></div>
    </main>
  )
  if (!user) return <SignIn onSignedIn={setUser} />

  return <Workspace key={user.id} user={user} logout={logout} signingOut={signingOut} sessionError={error} />
}

function Workspace({ user, logout, signingOut, sessionError }: {
  user: Account
  logout: () => void
  signingOut: boolean
  sessionError: string
}) {
  const [view, setView] = useState<View>(user.role === 'admin' ? 'users' : 'all')
  const [samples, setSamples] = useState<Sample[]>([])
  const [workflows, setWorkflows] = useState<Workflow[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [detail, setDetail] = useState<SampleDetail | null>(null)
  const [search, setSearch] = useState('')
  const [batches, setBatches] = useState<Batch[]>([])
  const [batchId, setBatchId] = useState<number>()
  const [step, setStep] = useState('')
  const [creatingBatch, setCreatingBatch] = useState<Sample[]>()
  const [bulk, setBulk] = useState<Sample[]>()
  const [registering, setRegistering] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [batchError, setBatchError] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setLoadError('')
      try {
        const [sampleList, workflowList] = await Promise.all([
          api.samples(controller.signal), api.workflows(controller.signal),
        ])
        if (controller.signal.aborted) return
        setSamples(sampleList)
        setWorkflows(workflowList)
        setSelected((id) => id ?? sampleList[0]?.id ?? null)
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(errorMessage(error))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    setBatchError(false)
    api.batches(controller.signal)
      .then(items => { if (!controller.signal.aborted) setBatches(items) })
      .catch(() => { if (!controller.signal.aborted) setBatchError(true) })
    return () => controller.abort()
  }, [refresh])

  useEffect(() => {
    if (selected === null) return
    const controller = new AbortController()
    api.sample(selected, controller.signal)
      .then((sample) => { if (!controller.signal.aborted) setDetail(sample) })
      .catch((error) => { if (!controller.signal.aborted) setActionError(errorMessage(error)) })
    return () => controller.abort()
  }, [selected, refresh])

  function selectView(next: View) {
    setBatchId(undefined)
    setStep('')
    setView(next)
    setSearch('')
    setActionError('')
    if (next === 'all' || next in statuses) {
      const first = samples.find((sample) => next === 'all' || sample.status === next)
      setSelected(first?.id ?? null)
    }
  }

  function acceptSample(sample: SampleDetail) {
    setDetail(sample)
    setSamples((items) => items.some((item) => item.id === sample.id)
      ? items.map((item) => item.id === sample.id ? sample : item)
      : [sample, ...items])
  }

  async function mutate(action: () => Promise<SampleDetail>, targetId?: number) {
    setBusy(true)
    setActionError('')
    try {
      const saved = await action()
      acceptSample(saved)
      if (targetId === undefined) {
        selectView('all')
        setSelected(saved.id)
      }
      return true
    } catch (error) {
      if (targetId !== undefined && error instanceof ApiError && error.status === 409) {
        const updated = await api.sample(targetId).catch(() => null)
        if (updated) acceptSample(updated)
        if (updated && !updated.run) {
          const latest = await api.workflows().catch(() => null)
          if (latest) setWorkflows(latest)
        }
      }
      setActionError(errorMessage(error))
      return false
    } finally {
      setBusy(false)
    }
  }

  function closeRegistration() {
    setActionError('')
    setRegistering(false)
  }

  const isWorkflows = view === 'workflows'
  const isUsers = view === 'users'
  const isInventory = view === 'inventory'
  const isSamples = !isWorkflows && !isUsers && !isInventory
  const pageTitle = isUsers ? 'Users' : isInventory ? 'Inventory' : isWorkflows ? 'Workflows' : 'Samples'
  const pageDescription = isUsers ? 'Create accounts and assign roles.'
    : isInventory ? 'Track reagent lots and instrument calibration.'
      : isWorkflows ? 'Review workflow definitions and step requirements.'
        : user.role === 'lab_user' ? 'Select samples at the same workflow step to create a batch.'
          : 'Track samples and their progress through the lab.'
  const batch = batches.find(item => item.id === batchId)
  const memberIds = batch && new Set(batch.sample_ids)
  const members = memberIds ? samples.filter(sample => memberIds.has(sample.id)) : samples
  const visible = view !== 'all' ? samples.filter(sample => sample.status === view)
    : step ? members.filter(sample => stepKey(sample) === step) : members
  const memberships = batches.filter(item => selected !== null && item.sample_ids.includes(selected))

  function openBatch(next?: Batch, nextStep = '') {
    selectView('all')
    setBatchId(next?.id)
    setStep(nextStep)
    const matches = samples.filter(sample => (!next || next.sample_ids.includes(sample.id)) && (!nextStep || stepKey(sample) === nextStep))
    setSelected(matches.find(sample => sample.id === selected)?.id ?? matches[0]?.id ?? null)
  }

  useEffect(() => {
    if (!loading && (batch || step) && !visible.some(sample => sample.id === selected)) {
      setSelected(visible[0]?.id ?? null)
    }
  }, [loading, batch, step, visible, selected])

  const queueTitle = isSamples && view !== 'all' ? statuses[view] : 'All samples'
  const assignableWorkflows = latestWorkflows(workflows).filter((workflow) => workflow.active)
  const canProcess = user.role === 'lab_user'
  const initials = user.name.split(/\s+/).slice(0, 2).map((name) => name[0]).join('').toUpperCase()

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Lab workspace">
          <div className="nav-label">Sample queues</div>
          {queues.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" className="nav-item" aria-current={view === id ? 'page' : undefined}
              disabled={busy} onClick={() => selectView(id)}>
              <Icon size={17} aria-hidden="true" /><span>{label}</span>
              <span className="nav-count">{id === 'all' ? samples.length : samples.filter((sample) => sample.status === id).length}</span>
            </button>
          ))}
          <div className="nav-label nav-separator">Laboratory</div>
          <button type="button" className="nav-item" aria-current={isInventory ? 'page' : undefined}
            disabled={busy} onClick={() => selectView('inventory')}><Package size={17} aria-hidden="true" />Inventory</button>
          <button type="button" className="nav-item" aria-current={isWorkflows ? 'page' : undefined}
            disabled={busy} onClick={() => selectView('workflows')}><GitBranch size={17} aria-hidden="true" />Workflows</button>
          {user.role === 'admin' && <button type="button" className="nav-item" aria-current={isUsers ? 'page' : undefined}
            disabled={busy} onClick={() => selectView('users')}><UsersRound size={17} aria-hidden="true" />Users</button>}
        </nav>
        <div className="sidebar-user"><span className="avatar" aria-hidden="true">{initials}</span>
          <div><strong>{user.name}</strong><small>{roleNames[user.role]}</small></div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <span>Workspace <ChevronRight size={13} aria-hidden="true" /> <strong>{pageTitle}</strong></span>
          <div className="session-controls">
            <span className="role-badge">{roleNames[user.role]}</span>
            <button className="button secondary" type="button" onClick={logout} disabled={signingOut || busy}>
              <LogOut size={15} aria-hidden="true" /> Sign out
            </button>
          </div>
        </header>
        <div className="content">
          <div className="page-heading">
            <div><h1>{pageTitle}</h1>
              <p>{pageDescription}</p>
            </div>
            {isSamples && canProcess && <button className="button primary" type="button" disabled={loading || busy || !!loadError} onClick={() => {
              setActionError('')
              setRegistering(true)
            }}><Plus size={18} aria-hidden="true" /> New sample</button>}
          </div>

          {sessionError && <div className="notice error" role="alert">{sessionError}</div>}
          {(isSamples || isWorkflows) && loadError && <div className="notice error" role="alert">{loadError} <button className="text-button" onClick={() => setRefresh((count) => count + 1)}>Retry</button></div>}
          {isSamples && !registering && actionError && <div className="notice error" role="alert">{actionError}</div>}
          {(isSamples || isWorkflows) && loading && <div className="panel empty" role="status">Loading workspace…</div>}
          {isUsers && <Users currentUser={user} />}
          {isInventory && <Inventory canRegister={canProcess} />}
          {isWorkflows && !loading && !loadError && (
            <Suspense fallback={<div className="panel empty" role="status">Loading workflows…</div>}>
              <WorkflowCatalog workflows={workflows} canEdit={user.role === 'admin'}
                onPublished={(workflow) => setWorkflows((items) => [...items, workflow]
                  .sort((a, b) => a.name.localeCompare(b.name) || b.version - a.version))}
                onAvailabilityChanged={(workflow) => setWorkflows((items) => items.map((item) =>
                  item.code === workflow.code ? { ...item, active: workflow.active } : item))}
                onRefresh={() => setRefresh((count) => count + 1)} />
            </Suspense>
          )}

          {isSamples && batchError && <div className="notice error" role="alert">
            Could not refresh batches. <button className="text-button" disabled={busy} onClick={() => setRefresh(count => count + 1)}>Retry</button>
          </div>}
          {view === 'all' && !loading && !loadError && <BatchFilters batches={batches} batch={batch}
            workflows={workflows} members={members} step={step} disabled={busy}
            onBatch={openBatch} onStep={value => openBatch(batch, value)}
            onRefresh={() => setRefresh(count => count + 1)} />}
          {isSamples && !loading && !loadError && (
            <div className="workspace">
              <SampleList key={[view, batchId, step].join('/')} onBatch={setCreatingBatch}
                onBulk={canProcess ? setBulk : undefined} busy={busy} title={batch?.name ?? queueTitle} samples={visible} selected={selected} search={search} onSearch={setSearch}
                onSelect={(sample) => {
                  if (busy) return
                  setActionError('')
                  setSelected(sample.id)
                  if (window.matchMedia('(max-width: 955px)').matches) {
                    document.getElementById('sample-record')?.focus()
                  }
                }} />
              <div id="sample-record" tabIndex={-1}>
                {memberships.length > 0 && <div className="panel batch-links">Batches
                  {memberships.map(item => <button type="button" className="text-button" disabled={busy}
                    key={item.id} onClick={() => openBatch(item)}>{item.name}</button>)}
                </div>}
                {detail && detail.id === selected ? (
                  <SampleRecord key={detail.id + ':' + (detail.run?.revision ?? 0)} sample={detail} workflows={assignableWorkflows} busy={busy} canProcess={canProcess} mutate={mutate} />
                ) : (
                  <section className="panel empty record-empty" aria-label="Sample record">
                    <FlaskConical size={26} aria-hidden="true" />
                    <p>{selected === null ? 'Select a sample to view its record' : actionError ? 'Sample record unavailable' : 'Loading sample record…'}</p>
                  </section>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
      {creatingBatch && <CreateBatchDialog samples={creatingBatch}
        workflow={workflows.find(item => item.id === creatingBatch[0].workflow_id)!}
        onClose={created => {
          setCreatingBatch(undefined)
          if (created) {
            setBatches(items => [created, ...items])
            openBatch(created)
          }
        }} />}
      {bulk && <BulkDialog samples={bulk} workflows={assignableWorkflows} onClose={completed => {
        setBulk(undefined)
        if (completed) {
          setLoading(true)
          setDetail(null)
          setActionError('')
          setRefresh(count => count + 1)
        }
      }} />}
      {registering && <NewSampleDialog busy={busy} error={actionError} onClose={closeRegistration} mutate={mutate} />}
    </div>
  )
}
