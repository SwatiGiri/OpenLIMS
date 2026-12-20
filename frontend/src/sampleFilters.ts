import type { Status, SampleType } from './api'
import { positiveId } from './workspace'
import { statuses, containers, sampleTypes } from './SamplesFields'

export const fields = {
  accession: 'Sample ID',
  statuses: 'Status',
  workflowIds: 'Workflow',
  step: 'Current step',
  types: 'Type',
  containers: 'Container',
  received: 'Received',
  expires: 'Expires',
}
export const facets = [
  'statuses',
  'workflowIds',
  'types',
  'containers',
] as const
export type Facet = (typeof facets)[number]
export type Field = keyof typeof fields
export const sizes = [5, 10, 25, 50, 100]
export type GridFilters = {
  sort?: string
  desc?: boolean
  page?: number
  size?: number
  group?: string
  types?: string[]
  statuses?: string[]
  containers?: string[]
  workflowIds?: string[]
}
export function validateGridFilters(raw: Record<string, unknown>): GridFilters {
  const out: GridFilters = {}
  if (typeof raw.sort === 'string' && Object.hasOwn(fields, raw.sort)) {
    out.sort = raw.sort
    if (raw.desc === true) out.desc = true
  }
  if (
    typeof raw.page === 'number' &&
    Number.isSafeInteger(raw.page) &&
    raw.page > 1
  )
    out.page = raw.page
  if (typeof raw.size === 'number' && sizes.includes(raw.size))
    out.size = raw.size
  if (facets.some((k) => k === raw.group)) out.group = String(raw.group)
  const valid = { statuses, types: sampleTypes, containers }
  for (const key of facets) {
    const values = raw[key]
    if (Array.isArray(values)) {
      const filtered = values.filter(
        (v): v is string =>
          typeof v === 'string' &&
          (key === 'workflowIds'
            ? /^\d+$/.test(v)
            : Object.hasOwn(valid[key], v)),
      )
      if (filtered.length) out[key] = [...new Set(filtered)]
    }
  }
  return out
}
type Scope = {
  status?: Status
  step?: string
  workflow?: number
  from?: string
  to?: string
  period?: 'received' | 'completed'
  type?: SampleType
}
export type Search = GridFilters & Scope
export function validDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return
  if (
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  )
    return value
}
export function validateSampleSearch(raw: Record<string, unknown>): Search {
  return {
    ...validateGridFilters(raw),
    status:
      typeof raw.status === 'string' && Object.hasOwn(statuses, raw.status)
        ? (raw.status as Status)
        : undefined,
    step:
      typeof raw.step === 'string' && /^\d+:.+/.test(raw.step)
        ? raw.step
        : undefined,
    workflow: positiveId(raw.workflow),
    type:
      typeof raw.type === 'string' && Object.hasOwn(sampleTypes, raw.type)
        ? (raw.type as SampleType)
        : undefined,
    from: validDate(raw.from),
    to: validDate(raw.to),
    period: raw.period === 'completed' ? 'completed' : undefined,
  }
}
