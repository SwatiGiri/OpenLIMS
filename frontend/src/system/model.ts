export const roles = ['Lab manager', 'Lab user', 'System admin'] as const
export type Role = (typeof roles)[number]
export const labs = ['Central Lab', 'West Lab', 'North Lab']
export const assays = [
  'Hematology',
  'Clinical chemistry',
  'Microbiology',
  'Molecular testing',
  'Immunology',
]
export const instruments = [
  'Cell counter',
  'Chemistry analyzer',
  'Culture reader',
  'Thermal cycler',
  'Plate reader',
]
export const people = [
  'Elena Park',
  'Noah Kim',
  'Maya Chen',
  'Anika Patel',
  'Jon Bell',
  'David Lee',
]
export const hour = 3600000,
  day = hour * 24
// Fixed, local-clock demo snapshot. Dates represent lab wall time.
export const now = new Date(2026, 11, 18, 17, 30).getTime()
export const midnight = new Date(2026, 11, 18).getTime()
export const short = (t: number) =>
  new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
export const stamp = (t: number) =>
  short(t) +
  ', ' +
  new Date(t).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
export const num = (n: number) => n.toLocaleString('en-US')
export type Stage =
  'Received' | 'Processing' | 'Review' | 'Released' | 'On hold'
export type Event = { when: number; who: string; what: string; note?: string }
export type Sample = {
  id: string
  lab: string
  assay: string
  type: string
  owner: string
  received: number
  due: number
  stage: Stage
  issue: string
  batch: string
  instrument: string
  lot: string
  events: Event[]
  released?: number
  resume?: Stage
  result?: string
}
export const issues = [
  'Label mismatch',
  'Missing consent record',
  'Container discrepancy',
  'Incomplete request',
]
export function generate() {
  let seed = 192
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const records: Sample[] = []
  for (const [l, lab] of labs.entries()) {
    let serial = 1000
    for (let ago = 61; ago >= 0; ago--) {
      const start = midnight - ago * day
      const volume = Math.round(
        (l === 0 ? 1 : l === 1 ? 0.64 : 0.41) *
          (66 + rand() * 51 + Math.sin(ago) * 9 + (ago < 14 ? 14 : 0)),
      )
      for (let j = 0; j < volume; j++) {
        const received = start + hour * (6 + (11.5 * j) / volume)
        const a = Math.floor(rand() * 5),
          assay = assays[a]
        const type = ['Blood', 'Plasma', 'Tissue', 'Blood', 'Plasma'][a]
        const owner = people[Math.floor(rand() * people.length)]
        const duration = (3 + rand() * 12) * (1 + a * 0.16)
        const due = received + (11 + a * 2) * hour
        const released = received + duration * hour
        const issue =
          ago < 4 && rand() < 0.036 ? issues[Math.floor(rand() * 4)] : ''
        const stage: Stage = issue
          ? 'On hold'
          : released <= now
            ? 'Released'
            : received + hour > now
              ? 'Received'
              : received + duration * 0.64 * hour > now
                ? 'Processing'
                : 'Review'
        const instrument = instruments[a] + ' ' + (l + 1) + '0' + (a + 1)
        const batch = 'B-' + (l + 1) + (1000 - ago) + '-' + (a + 1)
        const events: Event[] = [
          {
            when: received,
            who: owner,
            what: 'Sample received',
            note: type + ' · ' + assay,
          },
        ]
        if (issue)
          events.push({
            when: received,
            who: owner,
            what: 'Placed on hold',
            note: issue,
          })
        else {
          if (stage !== 'Received')
            events.push({
              when: received + hour,
              who: owner,
              what: 'Processing started',
              note: instrument,
            })
          if (stage === 'Released' || stage === 'Review')
            events.push({
              when: received + duration * 0.64 * hour,
              who: owner,
              what: 'Submitted for review',
              note: batch,
            })
          if (stage === 'Released')
            events.push({
              when: released,
              who: people[(people.indexOf(owner) + 1) % people.length],
              what: 'Record released',
            })
        }
        records.push({
          id: 'SL-' + (l + 1) + serial++,
          lab,
          assay,
          owner,
          received,
          due,
          stage,
          type,
          issue,
          batch,
          instrument,
          result:
            stage === 'Review' || stage === 'Released'
              ? 'Run ' +
                batch +
                ' · Quality check passed. Source file ' +
                instrument.replaceAll(' ', '-') +
                '-' +
                serial +
                '.csv'
              : undefined,
          lot: 'LOT-' + (l + 2) + (a + 1) + '-' + Math.floor(ago / 15),
          events,
          released: stage === 'Released' ? released : undefined,
        })
      }
    }
  }
  return records.sort((a, b) => b.received - a.received)
}
export const active = (r: Sample) => !r.released
export const late = (r: Sample) => active(r) && r.due < now
export const soon = (r: Sample) =>
  active(r) && r.due >= now && r.due <= now + 4 * hour
export const held = (r: Sample) => r.stage === 'On hold'
export const review = (r: Sample) => r.stage === 'Review'
export const metrics = [
  'Samples received',
  'Released',
  'Median turnaround',
  'On-time release',
] as const
export function summarize(rows: Sample[], start: number, end: number) {
  const incoming = rows.filter((r) => r.received >= start && r.received < end)
  const out = rows.filter(
    (r) => r.released && r.released >= start && r.released < end,
  )
  const times = out
    .map((r) => (r.released! - r.received) / hour)
    .sort((a, b) => a - b)
  const n = times.length
  const median = n
    ? (times[Math.floor(n / 2)] + times[Math.floor((n - 1) / 2)]) / 2
    : 0
  const ontime = out.filter((r) => r.released! <= r.due)
  return {
    values: [incoming.length, n, median, n ? (100 * ontime.length) / n : 0],
    sets: [incoming, out, out, ontime],
  }
}
export function formatMetric(value: number, i: number) {
  return i === 2
    ? value.toFixed(1) + ' h'
    : i === 3
      ? value.toFixed(1) + '%'
      : num(value)
}
export function exportRows(rows: Sample[]) {
  const fields = [
    'id',
    'lab',
    'assay',
    'type',
    'stage',
    'owner',
    'received',
    'due',
    'released',
    'batch',
    'instrument',
    'lot',
  ] as const
  const lines = rows.map((r) =>
    fields
      .map((k) => {
        const v = r[k]
        const s = typeof v === 'number' ? new Date(v).toISOString() : (v ?? '')
        return (
          '"' +
          (/^[=+@\-\t\r]/.test(s) ? "'" : '') +
          s.replaceAll('"', '""') +
          '"'
        )
      })
      .join(','),
  )
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([[fields.join(','), ...lines].join('\n')], { type: 'text/csv' }),
  )
  a.download = 'openlims-samples.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
