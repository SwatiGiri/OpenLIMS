import { useForm } from '@tanstack/react-form'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from '../components/ui/dialog'
import { containers, types, type RecordRow } from './model'
export function NewSample({
  initialId,
  data,
  close,
  save,
}: {
  initialId: string
  data: RecordRow[]
  close: () => void
  save: (s: RecordRow) => void
}) {
  const form = useForm({
    defaultValues: {
      id: initialId,
      type: types[0] as RecordRow['type'],
      container: containers[0] as RecordRow['container'],
    },
    onSubmit: ({ value }) =>
      save({
        ...value,
        id: value.id.trim(),
        status: 'Unassigned',
        step: '—',
        workflow: '—',
        received: Date.now(),
      }),
  })
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent>
        <DialogTitle>New sample</DialogTitle>
        <DialogDescription>
          This preview stores samples in memory until you reload.
        </DialogDescription>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            form.handleSubmit()
          }}
        >
          <form.Field
            name="id"
            validators={{
              onSubmit: ({ value }) =>
                !value.trim()
                  ? 'Enter an ID'
                  : data.some(
                        (s) =>
                          s.id.toLowerCase() === value.trim().toLowerCase(),
                      )
                    ? 'ID already registered'
                    : undefined,
            }}
          >
            {(f) => (
              <label>
                Sample ID
                <Input
                  placeholder="OL-1249"
                  value={f.state.value}
                  onChange={(e) => f.handleChange(e.target.value)}
                />
                <span role="alert">{f.state.meta.errors.join(' ')}</span>
              </label>
            )}
          </form.Field>
          <form.Field name="type">
            {(f) => (
              <label>
                Sample type
                <select
                  value={f.state.value}
                  onChange={(e) =>
                    f.handleChange(e.target.value as RecordRow['type'])
                  }
                >
                  {types.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            )}
          </form.Field>
          <form.Field name="container">
            {(f) => (
              <label>
                Container
                <select
                  value={f.state.value}
                  onChange={(e) =>
                    f.handleChange(e.target.value as RecordRow['container'])
                  }
                >
                  {containers.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            )}
          </form.Field>
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button>Add sample</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
