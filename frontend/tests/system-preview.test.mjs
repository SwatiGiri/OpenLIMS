import assert from 'node:assert/strict'
import test from 'node:test'
import {
  generate,
  labs,
  active,
  day,
  hour,
  midnight,
  now,
  summarize,
} from '../src/system/model.ts'

const data = generate()

test('The record, its activity and its source references agree', () => {
  assert.equal(new Set(data.map((s) => s.id)).size, data.length)
  for (const sample of data) {
    assert.equal(sample.events[0].when, sample.received)
    assert.equal(sample.stage === 'Released', !!sample.released)
    assert.ok(
      sample.events.every(
        (e, i) => e.when <= now && (!i || e.when >= sample.events[i - 1].when),
      ),
    )
    if (!active(sample)) {
      assert.ok(sample.result)
      assert.equal(sample.events.at(-1).when, sample.released)
    }
    assert.equal(sample.stage === 'On hold', !!sample.issue)
  }
})
test('Daily sample populations reconcile to the period within each lab', () => {
  for (const lab of labs) {
    const scope = data.filter((s) => s.lab === lab)
    const end = midnight + day
    const all = summarize(scope, end - 14 * day, end)
    const days = Array.from({ length: 14 }, (_, i) =>
      summarize(scope, end - (i + 1) * day, end - i * day),
    )
    for (let k = 0; k < 4; k++)
      assert.deepEqual(
        new Set(days.flatMap((d) => d.sets[k])),
        new Set(all.sets[k]),
      )
    assert.equal(all.values[3], (100 * all.sets[3].length) / all.sets[1].length)
  }
})
test('An overnight release counts on release day, with inclusive deadline and exclusive end', () => {
  const rows = [
    { received: -hour, released: hour, due: hour },
    { received: 0, released: 4 * hour, due: 3 * hour },
    { received: 2 * hour, released: day, due: day },
  ]
  assert.deepEqual(summarize(rows, 0, day).values, [2, 2, 3, 50])
})
