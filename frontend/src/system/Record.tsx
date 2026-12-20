import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { ArrowUpRight, ArrowRight, Check, AlertCircle } from 'lucide-react'
import { Button } from './ui/button'
import { Input } from './ui/input'
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetDescription,
  SheetHeader,
} from './ui/sheet'
import { Tabs, TabsList, TabsTrigger, TabsContent } from './ui/tabs'
import {
  Timeline,
  TimelineItem,
  TimelineIndicator,
  TimelineHeader,
  TimelineSeparator,
  TimelineContent,
  TimelineDate,
  TimelineTitle,
} from './ui/timeline'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from './ui/dialog'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from './ui/select'
import { Status } from './Register'
import {
  assays,
  hour,
  instruments,
  labs,
  now,
  stamp,
  type Sample,
  type Stage,
} from './model'
import type { Explore } from './Performance'

export function RecordSheet({
  sample: r,
  data,
  close,
  explore,
  edit,
  save,
}: {
  sample: Sample
  data: Sample[]
  close: () => void
  explore: Explore
  edit: boolean
  save: (s: Sample) => void
}) {
  const [action, choose] = useState<Stage>()
  const [note, write] = useState('')
  const [notice, notify] = useState('')
  const next: Stage =
    r.stage === 'Received'
      ? 'Processing'
      : r.stage === 'Processing'
        ? 'Review'
        : r.stage === 'Review'
          ? 'Released'
          : (r.resume ?? 'Received')
  const label = r.issue
    ? 'Resolve hold'
    : {
        Received: 'Resolve hold',
        Processing: 'Start processing',
        Review: 'Send for review',
        Released: 'Release record',
        'On hold': 'Place on hold',
      }[next]
  const requireNote = r.issue || action === 'On hold' || action === 'Review'
  const details = [
    ['Laboratory', r.lab],
    ['Assigned to', r.owner],
    ['Sample type', r.type],
    ['Workflow', r.assay + ' · v1'],
    ['Received', stamp(r.received)],
    ['Due', stamp(r.due)],
    ['Released', r.released ? stamp(r.released) : 'Pending'],
  ]
  function commit(stage: Stage) {
    const what = r.issue
      ? 'Hold resolved'
      : {
          Received: 'Hold resolved',
          Processing: 'Processing started',
          Review: 'Submitted for review',
          Released: 'Record released',
          'On hold': 'Placed on hold',
        }[stage]
    save({
      ...r,
      stage,
      resume: stage === 'On hold' ? r.stage : undefined,
      result: stage === 'Review' && !r.issue ? note.trim() : r.result,
      issue: stage === 'On hold' ? note.trim() : '',
      released: stage === 'Released' ? now : undefined,
      events: [
        ...r.events,
        { when: now, who: 'Maya Chen', what, note: note.trim() },
      ],
    })
    choose(undefined)
    write('')
    notify(r.id + ' updated · ' + stage)
  }
  return (
    <Sheet
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <SheetContent className="data-[side=right]:w-full data-[side=right]:sm:max-w-[510px] gap-0 overflow-y-auto break-words">
        <SheetHeader className="p-6">
          <SheetTitle className="text-xl flex flex-wrap break-all items-center pr-6 gap-3">
            {r.id}
            <Status stage={r.stage} />
          </SheetTitle>
          <SheetDescription>
            {r.type} · {r.assay}
          </SheetDescription>
        </SheetHeader>
        {notice && (
          <p role="status" className="px-6 pb-3 text-emerald-700 flex gap-2">
            <Check className="size-4" />
            {notice}
          </p>
        )}
        {r.issue && (
          <div className="mx-6 mb-4 bg-amber-50 rounded-lg p-3 text-amber-900 flex gap-2 items-center">
            <AlertCircle className="size-4" />
            {r.issue}
          </div>
        )}
        <Tabs defaultValue="Overview" className="gap-5 px-6 pb-6">
          <TabsList
            variant="line"
            className="border-b w-full justify-start overflow-x-auto"
          >
            {['Overview', 'Results', 'Traceability', 'Activity'].map((t) => (
              <TabsTrigger
                className="max-sm:px-1 max-sm:text-xs"
                key={t}
                value={t}
              >
                {t}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="Overview">
            <dl className="divide-y">
              {details.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[40%_1fr] py-3">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            <h3 className="mt-6 font-semibold">Latest activity</h3>
            <p className="mt-3">
              {r.events.at(-1)?.what} · {r.events.at(-1)?.who}
            </p>
            <p className="text-muted-foreground text-xs mt-1">
              {stamp(r.events.at(-1)!.when)}
            </p>
          </TabsContent>
          <TabsContent value="Results">
            {r.result ? (
              <div className="space-y-4">
                <div className="flex gap-3 items-center">
                  <h3 className="font-medium">Result record · v1</h3>
                  <Status stage={r.stage} />
                </div>
                <p className="break-words rounded-lg border p-4">{r.result}</p>
                <dl className="divide-y">
                  {[
                    ['Source', r.instrument],
                    ['Batch', r.batch],
                    [
                      'Submitted by',
                      r.events.find((e) => e.what === 'Submitted for review')
                        ?.who,
                    ],
                    [
                      'Released by',
                      r.events.find((e) => e.what === 'Record released')?.who ??
                        'Pending',
                    ],
                  ].map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[40%_1fr] py-3">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : (
              <p className="text-muted-foreground">
                No result submitted. The result record appears here after
                processing.
              </p>
            )}
          </TabsContent>
          <TabsContent value="Traceability">
            <p className="text-muted-foreground mb-2">
              Open a linked record to see the samples that share it.
            </p>
            {(['batch', 'instrument', 'lot'] as const).map((k) => {
              const related = data.filter((s) => s[k] === r[k])
              return (
                <button
                  key={k}
                  className="w-full flex justify-between gap-3 text-left items-center py-5 border-b hover:text-primary"
                  onClick={() => {
                    close()
                    explore(r[k], related)
                  }}
                >
                  <span>
                    <span className="block text-xs text-muted-foreground mb-1">
                      {
                        {
                          batch: 'Batch',
                          instrument: 'Scheduled instrument',
                          lot: 'Reserved reagent lot',
                        }[k]
                      }
                    </span>
                    {r[k]}
                  </span>
                  <span className="flex gap-1 items-center text-muted-foreground text-xs">
                    {related.length} samples <ArrowUpRight className="size-4" />
                  </span>
                </button>
              )
            })}
          </TabsContent>
          <TabsContent value="Activity">
            <Timeline defaultValue={r.events.length}>
              {r.events
                .slice()
                .reverse()
                .map((e, i) => (
                  <TimelineItem key={i} step={i + 1}>
                    <TimelineHeader>
                      <TimelineDate>{stamp(e.when)}</TimelineDate>
                      <TimelineTitle>{e.what}</TimelineTitle>
                    </TimelineHeader>
                    <TimelineIndicator />
                    <TimelineSeparator />
                    <TimelineContent>
                      {e.who}
                      {e.note ? ' · ' + e.note : ''}
                    </TimelineContent>
                  </TimelineItem>
                ))}
            </Timeline>
          </TabsContent>
        </Tabs>
        {edit && !r.released && (
          <div className="mt-auto p-5 border-t flex gap-2 justify-end">
            {!r.issue && (
              <Button variant="outline" onClick={() => choose('On hold')}>
                Place on hold
              </Button>
            )}
            <Button onClick={() => choose(next)}>
              {label}
              <ArrowRight />
            </Button>
          </div>
        )}
        <Dialog
          open={!!action}
          onOpenChange={(v) => {
            if (!v) {
              choose(undefined)
              write('')
            }
          }}
        >
          <DialogContent>
            <DialogTitle>
              {r.id} · {action === 'On hold' ? 'Place on hold' : label}
            </DialogTitle>
            <DialogDescription>
              {r.stage} → {action} · {r.assay}
              {action === 'Released' ? '. This closes the record.' : ''}
            </DialogDescription>
            {action === 'Released' && (
              <p className="rounded-md bg-muted p-3 break-words">{r.result}</p>
            )}
            <label>
              {r.issue
                ? 'Resolution'
                : action === 'On hold'
                  ? 'Reason'
                  : action === 'Review'
                    ? 'Result summary or source reference'
                    : 'Note (optional)'}
              <Input
                className="mt-2"
                value={note}
                onChange={(e) => write(e.target.value)}
              />
            </label>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline">Cancel</Button>
              </DialogClose>
              <Button
                disabled={!!requireNote && !note.trim()}
                onClick={() => action && commit(action)}
              >
                Confirm
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </SheetContent>
    </Sheet>
  )
}

export function Receive({
  data,
  close,
  save,
}: {
  data: Sample[]
  close: () => void
  save: (s: Sample) => void
}) {
  const form = useForm({
    defaultValues: { id: '', type: '', assay: '' },
    onSubmit: ({ value }) => {
      const a = assays.indexOf(value.assay)
      save({
        ...value,
        id: value.id.trim().toUpperCase(),
        received: now,
        due: now + hour * (11 + a * 2),
        stage: 'Received',
        issue: '',
        owner: 'Maya Chen',
        lab: labs[0],
        instrument: instruments[a] + ' 10' + (a + 1),
        batch: 'B-11000-' + (a + 1),
        lot: 'LOT-2' + (a + 1) + '-0',
        events: [{ when: now, who: 'Maya Chen', what: 'Sample received' }],
      })
    },
  })
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent>
        <DialogTitle>Receive sample</DialogTitle>
        <DialogDescription>
          Central Lab · Synthetic records only. Changes reset on reload.
        </DialogDescription>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            form.handleSubmit()
          }}
        >
          <form.Field
            name="id"
            validators={{
              onSubmit: ({ value }) =>
                !/^[a-z0-9][a-z0-9-]{1,30}$/i.test(value.trim())
                  ? 'Use 2–31 letters, numbers or hyphens'
                  : data.some((s) => s.id === value.trim().toUpperCase())
                    ? 'This ID already exists'
                    : undefined,
            }}
          >
            {(f) => (
              <label className="block">
                Sample ID
                <Input
                  className="mt-1"
                  placeholder="Scan or enter ID"
                  value={f.state.value}
                  onChange={(e) => f.handleChange(e.target.value)}
                />
                <span className="text-red-700" role="alert">
                  {f.state.meta.errors.join(' ')}
                </span>
              </label>
            )}
          </form.Field>
          {(['type', 'assay'] as const).map((k) => (
            <form.Field
              key={k}
              name={k}
              validators={{
                onSubmit: ({ value }) =>
                  !value ? 'Choose a value' : undefined,
              }}
            >
              {(f) => (
                <div>
                  {k === 'type' ? 'Sample type' : 'Workflow'}
                  <Select
                    value={f.state.value}
                    onValueChange={(v) => f.handleChange(v)}
                  >
                    <SelectTrigger className="mt-1 w-full">
                      <SelectValue placeholder="Select…" />
                    </SelectTrigger>
                    <SelectContent>
                      {(k === 'type'
                        ? ['Blood', 'Plasma', 'Tissue', 'Other']
                        : assays
                      ).map((v) => (
                        <SelectItem key={v} value={v}>
                          {v}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="text-red-700">
                    {f.state.meta.errors.join(' ')}
                  </span>
                </div>
              )}
            </form.Field>
          ))}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button>Receive sample</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
