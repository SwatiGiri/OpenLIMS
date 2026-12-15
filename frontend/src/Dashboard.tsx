import { ArrowRight, Boxes, FlaskConical, GitBranch, Inbox, UsersRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, latestWorkflows } from './api'
import type { Account, Batch, Sample, Workflow } from './api'
import { workflowActivity } from './activity'

export function AdminHome({ workflows, manage, catalog, edit }: {
  workflows: Workflow[]
  manage: () => void
  catalog: () => void
  edit: (workflow: Workflow) => void
}) {
  const [accounts, setAccounts] = useState<Account[] | null>()
  useEffect(() => {
    const controller = new AbortController()
    api.accounts(controller.signal)
      .then(items => { if (!controller.signal.aborted) setAccounts(items) })
      .catch(() => { if (!controller.signal.aborted) setAccounts(null) })
    return () => controller.abort()
  }, [])
  const current = latestWorkflows(workflows)
  const admins = accounts?.filter(item => item.role === 'admin').length ?? 0
  return <div className="dashboard">
    <div className="home-metrics">
      <button className="panel home-stat" onClick={catalog}>
        <span className="record-icon"><GitBranch /></span>
        <span><strong>Workflows</strong>{current.filter(item => item.active).length} active · {current.length} total</span>
        <ArrowRight size={17} />
      </button>
      <button className="panel home-stat" onClick={manage}>
        <span className="record-icon"><UsersRound /></span>
        <span><strong>Manage users</strong>{accounts ? `Admins (${admins}) · Lab users (${accounts.length - admins})`
          : accounts === null ? 'User counts unavailable' : 'Loading users…'}</span>
        <ArrowRight size={17} />
      </button>
    </div>
    <section className="panel">
      <div className="home-heading"><h2>Current workflows</h2>
        <button className="text-button" onClick={catalog}>Manage workflows <ArrowRight size={14} /></button>
      </div>
      {!current.length && <p className="empty">No workflows yet. Open Manage workflows to create one.</p>}
      {current.map(item => <div className="home-workflow" key={item.id}>
        <div><h3>{item.name} <span className="count">v{item.version}</span></h3>
          <p>{Object.keys(item.steps).length} steps · {item.description || item.code}</p></div>
        <span className={'status ' + (item.active ? 'status-completed' : '')}><span />{item.active ? 'Active' : 'Inactive'}</span>
        <button className="button secondary" onClick={() => edit(item)}>Edit workflow</button>
      </div>)}
    </section>
  </div>
}

export function LabHome({ workflows, samples, batches, unassigned, openStep, openSample }: {
  workflows: Workflow[]
  samples: Sample[]
  batches?: Batch[]
  unassigned: () => void
  openStep: (key: string) => void
  openSample: (id: number) => void
}) {
  const { groups, batchCount, inProgress } = workflowActivity(workflows, samples, batches ?? [])
  return <div className="dashboard">
    <div className="home-metrics">
      <div className="panel home-stat"><span className="record-icon"><FlaskConical /></span>
        <span>Samples in progress<strong>{inProgress}</strong></span></div>
      <div className="panel home-stat"><span className="record-icon"><Boxes /></span>
        <span>Running batches<strong>{batches ? batchCount : '—'}</strong></span></div>
      <button className="panel home-stat" onClick={unassigned}><span className="record-icon"><Inbox /></span>
        <span>Unassigned samples<strong>{samples.filter(item => item.status === 'unassigned').length}</strong></span>
        <ArrowRight size={17} /></button>
    </div>
    {!groups.length && <p className="panel empty">No active workflows or assigned samples.</p>}
    {groups.map(({ workflow, steps }) => <section className="panel" key={workflow.id}>
      <div className="home-heading"><GitBranch size={18} /><h2>{workflow.name}</h2>
        <span className="count">v{workflow.version}</span>{!workflow.active && <small>Inactive</small>}
      </div>
      <div className="home-step home-labels"><span>Workflow step</span><span>Samples</span><span>Running batches</span></div>
      {steps.map(step => <div className="home-step" key={step.key}>
        <div><span className={'status status-' + step.status}><span />{step.label}</span></div>
        <div className="home-ids">
          <button className="count" disabled={!step.samples.length} onClick={() => openStep(step.key)}
            aria-label={`View ${step.samples.length} samples at ${step.label}`}>{step.samples.length}</button>
          {step.samples.slice(0, 5).map(sample => <button className="text-button" key={sample.id}
            onClick={() => openSample(sample.id)}>{sample.accession}</button>)}
          {step.samples.length > 5 && <button className="text-button" onClick={() => openStep(step.key)}>+{step.samples.length - 5} more</button>}
        </div>
        <strong>{batches ? step.batches : '—'}</strong>
      </div>)}
    </section>)}
    {!!groups.length && <p>Each batch counts once overall and once at each in-progress step with at least one member.</p>}
  </div>
}
