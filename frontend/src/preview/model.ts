import type { Sample } from '../api'
export const themes = {
  Iris: '#7053ef',
  Tide: '#008a9f',
  Folio: '#c25731',
  Signal: '#65d8fd',
  Grove: '#348059',
}
export type Theme = keyof typeof themes
export const statuses = [
  'Unassigned',
  'In progress',
  'Completed',
  'Failed',
] as const
export const types = ['Blood', 'Plasma', 'Tissue', 'Other'] as const
export const containers = ['Tube', '96-well plate', 'Other'] as const
export const workflows = [
  'Hematology',
  'Plasma analysis',
  'Histology',
  'Quality control',
]
export type RecordRow = {
  id: string
  type: Capitalize<Sample['sample_type']>
  container: (typeof containers)[number]
  workflow: string
  step: string
  status: (typeof statuses)[number]
  received: number
  failedAt?: string
  reason?: string
  events?: { label: string; time: number }[]
}
export const labels = {
  id: 'Sample ID',
  type: 'Type',
  workflow: 'Workflow',
  step: 'Current step',
  status: 'Status',
  received: 'Received',
  container: 'Container',
}
export type Field = keyof typeof labels
export const facets = [
  'status',
  'type',
  'workflow',
  'container',
  'step',
] as const
export type Facet = (typeof facets)[number]
export function seed(): RecordRow[] {
  const now = Date.now()
  let n = 37
  const random = () => (n = (n * 16807) % 2147483647) / 2147483647
  return Array.from({ length: 248 }, (_, i) => {
    const t = [0, 1, 2, 0, 1, 2, 0, 1, 3][i % 9]
    const status =
      statuses[
        [1, 2, 1, 0, 3, 1, 2, 0, 1][i] ??
          (random() < 0.17 ? 0 : random() < 0.55 ? 1 : random() < 0.86 ? 2 : 3)
      ]
    const step =
      status === 'In progress'
        ? i % 2
          ? 'Review'
          : 'Intake check'
        : status === 'Unassigned'
          ? '—'
          : status
    const received =
      now - 60000 * (i < 9 ? 5 + i * 14 : 140 + (i - 9) * 40 + random() * 36)
    const failedAt = i % 2 ? 'Review' : 'Intake check'
    const events = []
    if (status !== 'Unassigned')
      events.push({ label: workflows[t] + ' assigned', time: received + 60000 })
    if (
      step === 'Review' ||
      status === 'Completed' ||
      (status === 'Failed' && failedAt === 'Review')
    )
      events.push({ label: 'Review', time: received + 180000 })
    if (status === 'Completed' || status === 'Failed')
      events.push({ label: status, time: received + 300000 })
    return {
      events,
      received,
      ...(status === 'Failed'
        ? {
            failedAt,
            reason:
              i % 2
                ? 'The recorded sample ID did not match the request.'
                : 'The sample label was unreadable.',
          }
        : {}),
      id: 'OL-' + (1248 - i),
      type: types[t],
      container: t === 2 || i % 7 === 4 ? '96-well plate' : 'Tube',
      workflow: status === 'Unassigned' ? '—' : workflows[t],
      step,
      status,
    }
  })
}
export function date(value: number) {
  return new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
