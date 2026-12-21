import type { Kind, SearchPage } from './search'

export type Role = 'lab_user' | 'admin' | 'manager'

export const roleNames: Record<Role, string> = {
  lab_user: 'Lab user',
  admin: 'System admin',
  manager: 'Lab manager',
}

export interface Account {
  id: number
  name: string
  email: string
  role: Role
}

interface Credentials {
  email: string
  password: string
}

interface AccountInput extends Credentials {
  name: string
  role: Role
}

export type Status = 'unassigned' | 'in-progress' | 'completed' | 'failed'
export type SampleType = 'blood' | 'tissue' | 'plasma' | 'other'
export type ContainerType = 'tube' | '96-well-plate' | 'other'

export interface SampleInput {
  accession: string
  sample_type: SampleType
  container_type: ContainerType
  expires_on: string | null
}

export interface SamplePreview {
  row: number
  values: string[]
  errors: string[]
  sample: SampleInput | null
}

export interface Sample extends SampleInput {
  id: number
  received_at: string
  completed_at: string | null
  workflow_id: number | null
  current_step: string | null
  current_step_label: string | null
  status: Status
}

interface BatchInput {
  name: string
  sample_ids: number[]
  workflow_id: number
  step: string
}

export interface Batch extends BatchInput {
  id: number
  created_by: string
  created_at: string
}

export interface StepRequirements {
  protocol?: string | null
  success_step?: string | null
  exception_step?: string | null
  reagent_type: string | null
  instrument_type: string | null
}

interface Step extends StepRequirements {
  label: string
  status: Exclude<Status, 'unassigned'>
  next: string[]
}

export interface Workflow {
  id: number
  code: string
  name: string
  description: string
  version: number
  active: boolean
  initial_step: string
  steps: Record<string, Step>
}

export interface WorkflowChatMessage {
  role: 'user' | 'assistant'
  content: string
}

interface WorkflowTestStep {
  id: string
  label: string
  status: Step['status']
}

export interface WorkflowTestRun {
  history: WorkflowTestStep[]
  available: WorkflowTestStep[]
}

export interface ReagentInput {
  name: string
  reagent_type: string
  lot_number: string
  expires_on: string
}

export interface ReagentLot extends ReagentInput {
  id: number
  active: boolean
}

export interface CalibrationDates {
  calibrated_on: string
  calibration_expires_on: string
}

interface InstrumentIdentity {
  instrument_id: string
  instrument_type: string
}

interface InstrumentInput extends InstrumentIdentity, CalibrationDates {}

export interface Instrument extends InstrumentInput {
  id: number
  active: boolean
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
  reagent_lot_id: number | null
  instrument_id: number | null
  reagent_lot: ReagentInput | null
  instrument: InstrumentIdentity | null
  instrument_calibrated_on: string | null
  instrument_calibration_expires_on: string | null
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
  reagent_lot_id: number | null
  instrument_id: number | null
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api' + path, options)
  if (response.status === 204) return undefined as T
  if (response.ok) return response.json()
  if (response.status === 403 && path.startsWith('/webhooks')) {
    window.dispatchEvent(new Event('openlims-session-ended'))
  }
  if (response.status === 401 && path !== '/auth/login' && path !== '/auth/me') {
    window.dispatchEvent(new Event('openlims-session-ended'))
  }

  const body = await response.json().catch(() => null)
  const detail = body?.detail
  const message = typeof detail === 'string'
    ? detail
    : Array.isArray(detail)
      ? detail.map((field) => field.msg).join(' ')
      : 'OpenLIMS could not complete the request.'
  throw new ApiError(response.status, message)
}

function write<T>(path: string, body: unknown, method: 'POST' | 'PATCH' = 'POST'): Promise<T> {
  return request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export const api = {
  search: (q: string, kind: Kind | '', offset: number, limit: number, signal: AbortSignal) => {
    const params = new URLSearchParams({ q, offset: String(offset), limit: String(limit) })
    if (kind) params.set('kind', kind)
    return request<SearchPage>('/search?' + params, { signal })
  },
  me: (signal?: AbortSignal) => request<Account>('/auth/me', { signal }),
  login: (credentials: Credentials) => write<Account>('/auth/login', credentials),
  logout: () => write<void>('/auth/logout', {}),
  accounts: (signal?: AbortSignal) => request<Account[]>('/admin/users', { signal }),
  createAccount: (account: AccountInput) => write<Account>('/admin/users', account),
  updateRole: (id: number, role: Role) => write<Account>('/admin/users/' + id, { role }, 'PATCH'),
  batches: (signal?: AbortSignal) => request<Batch[]>('/batches', { signal }),
  createBatch: (batch: BatchInput) => write<Batch>('/batches', batch),
  samples: (signal?: AbortSignal) => request<Sample[]>('/samples', { signal }),
  workflows: (signal?: AbortSignal) => request<Workflow[]>('/workflows', { signal }),
  chatAboutWorkflow: (messages: WorkflowChatMessage[], source: string | null) =>
    write<{ message: string; source: string | null }>('/admin/workflows/draft/chat', { messages, source }),
  openWorkflowDraft: (id: number, signal?: AbortSignal) =>
    request<{ source: string }>('/admin/workflows/' + id + '/draft', { signal }),
  testWorkflowDraft: (source: string, moves: string[]) =>
    write<WorkflowTestRun>('/admin/workflows/draft/test', { source, moves }),
  publishWorkflow: (source: string) => write<Workflow>('/admin/workflows', { source }),
  publishWorkflowVersion: (id: number, source: string) =>
    write<Workflow>('/admin/workflows/' + id + '/versions', { source }),
  setWorkflowAvailability: (id: number, active: boolean) =>
    write<Workflow>('/admin/workflows/' + id + '/availability', { active }, 'PATCH'),
  publishRequirements: (id: number, steps: Record<string, StepRequirements>) => write<Workflow>(
    '/workflows/' + id + '/versions', { steps },
  ),
  reagents: (signal?: AbortSignal, type?: string) => request<ReagentLot[]>(
    '/reagents' + (type ? '?' + new URLSearchParams({ reagent_type: type, active_only: 'true' }) : ''), { signal },
  ),
  instruments: (signal?: AbortSignal, type?: string) => request<Instrument[]>(
    '/instruments' + (type ? '?' + new URLSearchParams({ instrument_type: type, active_only: 'true' }) : ''), { signal },
  ),
  registerReagent: (lot: ReagentInput) => write<ReagentLot>('/reagents', lot),
  registerInstrument: (instrument: InstrumentInput) => write<Instrument>('/instruments', instrument),
  updateCalibration: (id: number, calibration: CalibrationDates) => write<Instrument>(
    '/instruments/' + id + '/calibration', calibration, 'PATCH',
  ),
  sample: (id: number, signal?: AbortSignal) => request<SampleDetail>('/samples/' + id, { signal }),
  validateSamples: (rows: string[][]) => write<SamplePreview[]>('/samples/import/validate', rows),
  previewSamples: (file: File) => request<SamplePreview[]>('/samples/import/preview', {
    method: 'POST', body: file,
  }),
  importSamples: (samples: SampleInput[]) => write<Sample[]>('/samples/import', samples),
  register: (sample: SampleInput) => write<SampleDetail>('/samples', sample),
  assign: (id: number, workflowId: number) => write<SampleDetail>(
    '/samples/' + id + '/workflow', { workflow_id: workflowId },
  ),
  transition: (id: number, transition: TransitionInput) => write<SampleDetail>(
    '/samples/' + id + '/transitions', transition,
  ),
}

export function latestWorkflows(workflows: Workflow[]): Workflow[] {
  const latest = new Map<string, Workflow>()
  for (const workflow of workflows) {
    const previous = latest.get(workflow.code)
    if (!previous || previous.version < workflow.version) latest.set(workflow.code, workflow)
  }
  return [...latest.values()]
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Could not reach OpenLIMS. Please try again.'
}
