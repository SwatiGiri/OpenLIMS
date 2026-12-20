import type { ContainerType, SampleType, Status } from './api'
import { Badge } from './system/ui/badge'
export const statuses: Record<Status, string> = {
  unassigned: 'Unassigned',
  'in-progress': 'In progress',
  completed: 'Completed',
  failed: 'Failed',
}

export const sampleTypes: Record<SampleType, string> = {
  blood: 'Blood',
  tissue: 'Tissue',
  plasma: 'Plasma',
  other: 'Other',
}

export const containers: Record<ContainerType, string> = {
  tube: 'Tube',
  '96-well-plate': '96-well plate',
  other: 'Other',
}

const colors = {
  unassigned: 'secondary',
  'in-progress': 'info-light',
  completed: 'success-light',
  failed: 'destructive-light',
} as const
export function StatusBadge({ status }: { status: Status }) {
  return (
    <Badge size="lg" variant={colors[status]}>
      {statuses[status]}
    </Badge>
  )
}
