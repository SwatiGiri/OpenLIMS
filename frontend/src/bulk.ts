import type { Sample, SampleDetail, Workflow } from './api'

export interface BulkAction {
  label: string
  samples: Sample[]
  workflow: Workflow
  move?: { from: string, to: string, revisions: Map<number, number> }
}

export function bulkActions(selected: Sample[], workflows: Workflow[], details: SampleDetail[]) {
  const unassigned = selected.filter(sample => sample.status === 'unassigned')
  const actions: BulkAction[] = unassigned.length ? workflows.map(workflow => ({
    workflow, samples: unassigned, label: `Assign ${workflow.name} · v${workflow.version}`,
  })) : []
  const groups = new Map<string, SampleDetail[]>()
  const pending = new Set(selected.filter(sample => sample.status === 'in-progress').map(sample => sample.id))
  for (const sample of details) {
    if (!pending.delete(sample.id) || sample.status !== 'in-progress' || !sample.run) continue
    const key = JSON.stringify([sample.run.workflow.id, sample.run.current_step])
    const group = groups.get(key) ?? []
    group.push(sample)
    groups.set(key, group)
  }
  for (const samples of groups.values()) {
    const { workflow, current_step: from } = samples[0].run!
    const revisions = new Map(samples.map(sample => [sample.id, sample.run!.revision]))
    const current = workflow.steps[from]
    for (const to of current.next) {
      actions.push({
        workflow, samples, move: { from, to, revisions },
        label: `${workflow.name} · v${workflow.version} · ${current.label} → ${workflow.steps[to].label}`,
      })
    }
  }
  return actions
}

export async function applyBulk(action: BulkAction, save: (sample: Sample) => Promise<SampleDetail>) {
  const saved: SampleDetail[] = []
  const errors: { sample: Sample, error: unknown }[] = []
  for (const sample of action.samples) {
    try {
      saved.push(await save(sample))
    } catch (error) {
      errors.push({ sample, error })
    }
  }
  return { saved, errors }
}
