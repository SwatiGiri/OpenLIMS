import assert from 'node:assert/strict'
import test from 'node:test'
import { workflowActivity } from '../src/activity.ts'

const workflow = { id: 1, code: 'receipt', active: true, version: 1, initial_step: 'intake', steps: {
  review: { status: 'in-progress', next: ['done', 'failed'] },
  intake: { status: 'in-progress', next: ['review', 'failed'] },
  done: { status: 'completed', next: [] },
  failed: { status: 'failed', next: [] },
} }
const sample = (id, current_step, workflow_id = 1) => ({
  id, current_step, workflow_id, status: workflow.steps[current_step]?.status ?? 'unassigned',
})

test('split and overlapping batches follow current positions and count once overall', () => {
  const { groups, inProgress, batchCount } = workflowActivity([workflow], [
    sample(1, 'intake'), sample(2, 'review'), sample(3, 'review'), sample(4, 'done'),
    sample(5, 'failed'), sample(6, null, null),
  ], [
    { id: 1, sample_ids: [1, 2, 3, 4] }, { id: 2, sample_ids: [2, 3] }, { id: 3, sample_ids: [4, 5] },
  ])
  assert.equal(inProgress, 3)
  assert.equal(batchCount, 2)
  const byKey = Object.fromEntries(groups[0].steps.map(step =>
    [step.key, [step.samples.map(item => item.id), step.batches]]))
  assert.deepEqual(byKey, {
    '1:intake': [[1], 1], '1:review': [[2, 3], 2], '1:done': [[4], 0], '1:failed': [[5], 0],
  })
})

test('show empty steps on current active workflows and retain occupied older and inactive versions', () => {
  const workflows = [workflow, { ...workflow, id: 2, version: 2 }, { ...workflow, id: 3, version: 3 },
    { ...workflow, id: 4, code: 'other', active: false }]
  const { groups } = workflowActivity(workflows, [sample(1, 'review'), sample(2, 'review', 4)], [])
  assert.deepEqual(groups.map(group => group.workflow.id), [1, 3, 4])
  assert.equal(groups[1].steps.length, 4)
  assert.equal(groups[1].steps[0].key, '3:intake')
  assert.ok(groups[1].steps.every(step => !step.samples.length && !step.batches))
})
