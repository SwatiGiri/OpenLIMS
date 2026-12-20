import { createContext, useContext } from 'react'
import type { Account, Batch, Sample, Workflow } from './api'

export const WorkspaceContext = createContext<{
  searchReset: number
  user: Account
  samples: Sample[]
  workflows: Workflow[]
  batches: Batch[]
  batchError: boolean
  batchesPending: boolean
  refresh: number
  reload: () => void
} | null>(null)
export function useWorkspace() {
  const workspace = useContext(WorkspaceContext)
  if (!workspace) throw Error('Missing workspace provider')
  return workspace
}

export function positiveId(value: unknown): number | undefined {
  if (
    typeof value !== 'number' &&
    (typeof value !== 'string' || !/^\d+$/.test(value))
  )
    return
  const n = Number(value)
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}
