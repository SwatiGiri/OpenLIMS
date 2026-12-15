import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBulk, bulkActions } from '../src/bulk.ts'

const workflow = { id: 1, version: 1, name: 'Receipt', steps: {
  intake: { label: 'Intake', next: ['review'] },
  review: { label: 'Review', next: ['done'] },
  done: { label: 'Complete', next: [] },
} }
const pending = (id, current_step, version = 1) => ({
  id, status: 'in-progress', run: { workflow: { ...workflow, id: version, version }, current_step, revision: id + 2 },
})
const selected = [
  { id: 1, status: 'unassigned' }, pending(2, 'intake'), pending(3, 'review'),
  pending(4, 'intake', 2), pending(5, 'intake'), { id: 6, status: 'completed' }, { id: 7, status: 'failed' },
]

test('separates assignments and moves by workflow version and source step', () => {
  const actions = bulkActions(selected, [workflow], [...selected, pending(8, 'intake')])
  assert.deepEqual(actions.map(action => action.samples.map(sample => sample.id)), [[1], [2, 5], [3], [4]])
  assert.equal(actions[1].move.to, 'review')
  assert.deepEqual([...actions[1].move.revisions], [[2, 4], [5, 7]])
})

test('finished records and stale selections cannot be moved', () => {
  assert.deepEqual(bulkActions(selected, [], [{ id: 2, status: 'completed' }]), [])
})

test('continues after a conflict and reports the affected sample', async () => {
  const [action] = bulkActions(selected, [], selected)
  const conflict = new Error('Revision changed')
  const result = await applyBulk(action, async sample => {
    if (sample.id === 2) throw conflict
    return sample
  })
  assert.deepEqual(result.errors, [{ sample: selected[1], error: conflict }])
  assert.deepEqual(result.saved, [selected[4]])
})
