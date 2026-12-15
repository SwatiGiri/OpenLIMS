import type { Batch, Sample, Workflow } from './api'

export function workflowActivity(workflows: Workflow[], samples: Sample[], batches: Batch[]) {
  const byStep = new Map<string, Sample[]>()
  const running = new Map<string, Set<number>>()
  const positions = new Map<number, string>()
  const occupied = new Set<number>()
  const activeBatches = new Set<number>()
  for (const sample of samples) {
    if (sample.workflow_id === null || !sample.current_step) continue
    occupied.add(sample.workflow_id)
    const key = sample.workflow_id + ':' + sample.current_step
    const group = byStep.get(key) ?? []
    group.push(sample)
    byStep.set(key, group)
    if (sample.status === 'in-progress') positions.set(sample.id, key)
  }
  for (const batch of batches) {
    for (const id of batch.sample_ids) {
      const key = positions.get(id)
      if (!key) continue
      const ids = running.get(key) ?? new Set<number>()
      ids.add(batch.id)
      running.set(key, ids)
      activeBatches.add(batch.id)
    }
  }
  const versions = new Map<string, number>()
  for (const item of workflows) versions.set(item.code, Math.max(versions.get(item.code) ?? 0, item.version))
  const groups = workflows.filter(item => occupied.has(item.id) ||
    (item.active && item.version === versions.get(item.code))).map(workflow => {
    // Follow transitions from the entry step, visiting shared destinations only once.
    const order = new Set([workflow.initial_step])
    for (const id of order) for (const next of workflow.steps[id].next) order.add(next)
    for (const id of Object.keys(workflow.steps)) order.add(id)
    const steps = [...order].map(id => {
      const key = workflow.id + ':' + id
      return { key, ...workflow.steps[id], samples: byStep.get(key) ?? [], batches: running.get(key)?.size ?? 0 }
    }).sort((a, b) => Number(b.status === 'in-progress') - Number(a.status === 'in-progress'))
    return { workflow, steps }
  })
  return { groups, batchCount: activeBatches.size, inProgress: positions.size }
}
