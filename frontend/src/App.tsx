import {
  CheckCircle2, ChevronRight, CircleDashed, FlaskConical, GitBranch, Inbox, Layers3, Plus, XCircle,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { ApiError, api, errorMessage } from './api'
import type { Sample, SampleDetail, Status, Workflow } from './api'
import { NewSampleDialog, SampleList, SampleRecord, StatusBadge, statuses } from './Samples'

const queues = [
  { id: 'all', label: 'All samples', icon: Layers3 },
  { id: 'unassigned', label: 'Unassigned', icon: Inbox },
  { id: 'in-progress', label: 'In progress', icon: CircleDashed },
  { id: 'completed', label: 'Completed', icon: CheckCircle2 },
  { id: 'failed', label: 'Failed', icon: XCircle },
] as const

type View = 'all' | Status | 'workflows'

export function App() {
  const [view, setView] = useState<View>('all')
  const [samples, setSamples] = useState<Sample[]>([])
  const [workflows, setWorkflows] = useState<Workflow[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [detail, setDetail] = useState<SampleDetail | null>(null)
  const [search, setSearch] = useState('')
  const [registering, setRegistering] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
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
    setView(next)
    setSearch('')
    setActionError('')
    if (next !== 'workflows') {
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
  const visible = view === 'all' ? samples : samples.filter((sample) => sample.status === view)
  const queueTitle = view === 'all' || isWorkflows ? 'All samples' : statuses[view]

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-symbol"><FlaskConical size={23} strokeWidth={1.8} /></span>
          <span>Open<span className="brand-lims">LIMS</span></span>
        </div>
        <nav aria-label="Lab workspace">
          <div className="nav-label">Sample queues</div>
          {queues.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" className="nav-item" aria-current={view === id ? 'page' : undefined}
              disabled={busy} onClick={() => selectView(id)}>
              <Icon size={17} aria-hidden="true" /><span>{label}</span>
              <span className="nav-count">{id === 'all' ? samples.length : samples.filter((sample) => sample.status === id).length}</span>
            </button>
          ))}
          <div className="nav-label nav-separator">Configuration</div>
          <button type="button" className="nav-item" aria-current={isWorkflows ? 'page' : undefined}
            disabled={busy} onClick={() => selectView('workflows')}><GitBranch size={17} aria-hidden="true" />Workflows</button>
        </nav>
        <div className="sidebar-user"><span className="avatar" aria-hidden="true">DL</span>
          <div><strong>Demo Lab User</strong><small>Local workspace</small></div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <span>Workspace <ChevronRight size={13} aria-hidden="true" /> <strong>{isWorkflows ? 'Workflows' : 'Samples'}</strong></span>
          <span className="demo"><i /> Demo mode</span>
        </header>
        <div className="content">
          <div className="page-heading">
            <div><h1>{isWorkflows ? 'Workflows' : 'Samples'}</h1>
              <p>{isWorkflows ? 'Review the available workflow definitions and their steps.' : 'Register samples and track their progress through the lab.'}</p>
            </div>
            {!isWorkflows && <button className="button primary" type="button" disabled={loading || busy || !!loadError} onClick={() => {
              setActionError('')
              setRegistering(true)
            }}><Plus size={18} aria-hidden="true" /> New sample</button>}
          </div>

          {loadError && <div className="notice error" role="alert">{loadError} <button className="text-button" onClick={() => setRefresh((count) => count + 1)}>Retry</button></div>}
          {!registering && actionError && <div className="notice error" role="alert">{actionError}</div>}
          {loading && <div className="panel empty" role="status">Loading workspace…</div>}

          {!loading && !loadError && (isWorkflows ? <WorkflowCatalog workflows={workflows} /> : (
            <div className="workspace">
              <SampleList title={queueTitle} samples={visible} selected={selected} search={search} onSearch={setSearch}
                onSelect={(sample) => {
                  if (busy) return
                  setActionError('')
                  setSelected(sample.id)
                  if (window.matchMedia('(max-width: 955px)').matches) {
                    document.getElementById('sample-record')?.focus()
                  }
                }} />
              <div id="sample-record" tabIndex={-1}>
                {detail && detail.id === selected ? (
                  <SampleRecord key={detail.id + ':' + (detail.run?.revision ?? 0)} sample={detail} workflows={workflows} busy={busy} mutate={mutate} />
                ) : (
                  <section className="panel empty record-empty" aria-label="Sample record">
                    <FlaskConical size={26} aria-hidden="true" />
                    <p>{selected === null ? 'Select a sample to view its record' : actionError ? 'Sample record unavailable' : 'Loading sample record…'}</p>
                  </section>
                )}
              </div>
            </div>
          ))}
        </div>
      </main>
      {registering && <NewSampleDialog busy={busy} error={actionError} onClose={closeRegistration} mutate={mutate} />}
    </div>
  )
}

function WorkflowCatalog({ workflows }: { workflows: Workflow[] }) {
  return (
    <div className="catalog">
      {workflows.length === 0 && <div className="panel empty">No workflow definitions available.</div>}
      {workflows.map((workflow) => {
        const stepIds = Object.keys(workflow.steps).sort((left, right) => {
          const a = workflow.steps[left]
          const b = workflow.steps[right]
          if (left === workflow.initial_step) return -1
          if (right === workflow.initial_step) return 1
          return ['in-progress', 'completed', 'failed'].indexOf(a.status)
            - ['in-progress', 'completed', 'failed'].indexOf(b.status)
        })
        return (
          <section className="panel workflow-card" key={workflow.id}>
            <div className="record-heading"><div className="record-identity">
              <span className="record-icon"><GitBranch size={22} aria-hidden="true" /></span>
              <div><div className="record-label">Version {workflow.version}</div><h2>{workflow.name}</h2></div>
            </div></div>
            <p className="workflow-description">{workflow.description}</p>
            <ul className="definition-steps">
              {stepIds.map((id) => {
                const step = workflow.steps[id]
                return <li key={id}>
                  <div><strong>{step.label}</strong>
                    <small>{step.next.length ? 'Next → ' + step.next.map((next) => workflow.steps[next].label).join(' or ') : 'End of workflow'}</small>
                  </div>
                  <StatusBadge status={step.status} />
                </li>
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
