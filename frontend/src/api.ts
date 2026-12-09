export type Status = 'unassigned' | 'in-progress' | 'completed' | 'failed'
export type SampleType = 'blood' | 'tissue' | 'plasma' | 'other'
export type ContainerType = 'tube' | '96-well-plate' | 'other'

export interface SampleInput {
  accession: string
  sample_type: SampleType
  container_type: ContainerType
  expires_on: string | null
}

export interface Sample extends SampleInput {
  id: number
  received_at: string
  current_step_label: string | null
  status: Status
}

interface Step {
  label: string
  status: Exclude<Status, 'unassigned'>
  next: string[]
}

export interface Workflow {
  id: number
  name: string
  description: string
  version: number
  initial_step: string
  steps: Record<string, Step>
}

interface WorkflowEvent {
  id: number
  from_step: string | null
  to_step: string
  actor: { name: string }
  occurred_at: string
  note: string | null
  volume_ul: number | null
  concentration_ng_ul: number | null
}

export interface Run {
  workflow: Workflow
  current_step: string
  revision: number
  events: WorkflowEvent[]
}

export interface SampleDetail extends Sample {
  received_by: { name: string }
  run: Run | null
}

interface TransitionInput {
  revision: number
  to_step: string
  note: string | null
  volume_ul: number | null
  concentration_ng_ul: number | null
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api' + path, options)
  if (response.ok) return response.json()

  const body = await response.json().catch(() => null)
  const detail = body?.detail
  const message = typeof detail === 'string'
    ? detail
    : Array.isArray(detail)
      ? detail.map((field) => field.msg).join(' ')
      : 'OpenLIMS could not complete the request.'
  throw new ApiError(response.status, message)
}

function post<T>(path: string, body: unknown): Promise<T> {
  return request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export const api = {
  samples: (signal?: AbortSignal) => request<Sample[]>('/samples', { signal }),
  workflows: (signal?: AbortSignal) => request<Workflow[]>('/workflows', { signal }),
  sample: (id: number, signal?: AbortSignal) => request<SampleDetail>('/samples/' + id, { signal }),
  register: (sample: SampleInput) => post<SampleDetail>('/samples', sample),
  assign: (id: number, workflowId: number) => post<SampleDetail>(
    '/samples/' + id + '/workflow', { workflow_id: workflowId },
  ),
  transition: (id: number, transition: TransitionInput) => post<SampleDetail>(
    '/samples/' + id + '/transitions', transition,
  ),
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Could not reach OpenLIMS. Please try again.'
}
