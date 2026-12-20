import { formatInventoryDate } from './inventoryDate'
import { Plus, ArrowDown, ArrowUp } from 'lucide-react'
import { useState, useEffect } from 'react'
import { useForm } from '@tanstack/react-form'
import { useQuery } from '@tanstack/react-query'
import { useNavigationGuard } from './navigationGuard'
import { Link } from '@tanstack/react-router'
import { api, errorMessage, type Instrument, type ReagentLot } from './api'
import { Input } from './system/ui/input'
import { Button } from './system/ui/button'
import { Badge } from './system/ui/badge'
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogFooter,
  DialogDescription,
} from './system/ui/dialog'
import type { SearchTarget } from './search'

type Kind = 'instrument' | 'reagent'
type Item = Instrument | ReagentLot
function expiry(item: Item) {
  return 'instrument_id' in item ? item.calibration_expires_on : item.expires_on
}

export function Inventory({
  kind,
  canRegister,
  target,
  recordId,
}: {
  kind: Kind
  target?: SearchTarget
  canRegister: boolean
  recordId?: string
}) {
  const equipment = kind === 'instrument'
  const {
    data = [],
    error,
    isPending,
    refetch,
  } = useQuery<Item[]>({
    queryKey: ['inventory', kind],
    queryFn: ({ signal }) =>
      equipment ? api.instruments(signal) : api.reagents(signal),
    staleTime: 0,
  })
  const [edit, start] = useState<Instrument | 'new' | null>(null)
  const [feedback, report] = useState('')
  const [search, find] = useState('')
  const [status, filter] = useState('')
  const [ascending, sort] = useState(true)
  useEffect(() => {
    find('')
    filter('')
  }, [recordId])
  const rows = data
    .filter((item) => {
      const text =
        'instrument_id' in item
          ? [item.instrument_id, item.instrument_type]
          : [item.name, item.reagent_type, item.lot_number]
      return (
        (!status || item.active === (status === 'active')) &&
        text.some((v) => v.toLowerCase().includes(search.trim().toLowerCase()))
      )
    })
    .sort((a, b) => expiry(a).localeCompare(expiry(b)) * (ascending ? 1 : -1))
  const inactive = equipment ? 'Inactive' : 'Expired'
  const Sort = ascending ? ArrowDown : ArrowUp
  return (
    <>
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          {equipment ? 'Instruments' : 'Reagent lots'}
        </h1>
        {canRegister && (
          <Button onClick={() => start('new')}>
            <Plus />
            {equipment ? 'Register instrument' : 'Register lot'}
          </Button>
        )}
      </div>
      {feedback && (
        <p className="text-emerald-700" role="status">
          {feedback}
        </p>
      )}
      {error && (
        <p role="alert">
          {errorMessage(error)}{' '}
          <Button variant="link" onClick={() => refetch()}>
            Retry
          </Button>
        </p>
      )}
      {!isPending &&
        !error &&
        recordId &&
        !data.some((r) => r.id === Number(recordId)) && (
          <p role="alert">Inventory record not found.</p>
        )}
      <section className="rounded-xl border shadow-xs">
        <div className="flex items-center flex-wrap gap-3 p-4">
          <Input
            className="sm:max-w-xs"
            type="search"
            aria-label="Search inventory"
            placeholder={
              equipment
                ? 'Search ID or instrument type'
                : 'Search name, lot number or type'
            }
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          <select
            className="text-[13px] rounded-md px-3 h-9 border bg-background"
            aria-label="Inventory status"
            value={status}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">{inactive}</option>
          </select>
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            {rows.length} of {data.length}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px] whitespace-nowrap">
            <thead className="bg-muted/60 text-muted-foreground border-y [&_th]:font-medium [&_th]:px-4 [&_th]:h-10">
              <tr>
                <th>{equipment ? 'Instrument ID' : 'Reagent'}</th>
                <th>Type</th>
                <th>{equipment ? 'Last calibrated' : 'Lot number'}</th>
                <th aria-sort={ascending ? 'ascending' : 'descending'}>
                  <button
                    className="flex items-center gap-2 hover:text-foreground"
                    onClick={() => sort(!ascending)}
                  >
                    {equipment ? 'Valid through' : 'Expires'}
                    <Sort className="size-3.5" />
                  </button>
                </th>
                <th>Status</th>
                {canRegister && equipment && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((item) => {
                const instrument = 'instrument_id' in item
                return (
                  <tr
                    key={item.id}
                    {...target?.(kind, item.id)}
                    className="hover:bg-muted/40 data-[search-target]:bg-blue-50 [&_td]:px-4 [&_td]:h-14"
                  >
                    <td className="font-medium hover:underline">
                      {instrument ? (
                        <Link
                          to="/inventory/instruments/$instrumentId"
                          params={{ instrumentId: String(item.id) }}
                        >
                          {item.instrument_id}
                        </Link>
                      ) : (
                        <Link
                          to="/inventory/reagents/$lotId"
                          params={{ lotId: String(item.id) }}
                        >
                          {item.name}
                        </Link>
                      )}
                    </td>
                    <td>
                      {instrument ? item.instrument_type : item.reagent_type}
                    </td>
                    <td>
                      {instrument
                        ? formatInventoryDate(item.calibrated_on)
                        : item.lot_number}
                    </td>
                    <td>{formatInventoryDate(expiry(item))}</td>
                    <td>
                      <Badge
                        variant={
                          item.active ? 'success-light' : 'destructive-light'
                        }
                      >
                        {item.active ? 'Active' : inactive}
                      </Badge>
                    </td>
                    {canRegister && instrument && (
                      <td className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => start(item)}
                          aria-label={
                            'Update calibration for ' + item.instrument_id
                          }
                        >
                          Update calibration
                        </Button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <p className="py-10 text-center text-muted-foreground" role="status">
            {isPending
              ? 'Loading inventory…'
              : error
                ? 'Inventory unavailable'
                : data.length
                  ? 'No matching records'
                  : 'No records registered'}
          </p>
        )}
      </section>
      {edit && (
        <InventoryDialog
          kind={kind}
          instrument={edit === 'new' ? undefined : edit}
          types={[
            ...new Set(
              data.map((i) =>
                'instrument_type' in i ? i.instrument_type : i.reagent_type,
              ),
            ),
          ]}
          close={() => start(null)}
          saved={(message) => {
            start(null)
            report(message)
            find('')
            filter('')
            void refetch()
          }}
        />
      )}
    </>
  )
}

function InventoryDialog({
  kind,
  instrument,
  types,
  close,
  saved,
}: {
  kind: Kind
  instrument?: Instrument
  types: string[]
  close: () => void
  saved: (message: string) => void
}) {
  const reagent = kind === 'reagent'
  const action = reagent
    ? 'Register reagent lot'
    : instrument
      ? 'Update calibration'
      : 'Register instrument'
  const [error, report] = useState('')
  const form = useForm({
    defaultValues: {
      name: '',
      type: '',
      identifier: '',
      date: instrument?.calibrated_on ?? '',
      end: instrument?.calibration_expires_on ?? '',
    },
    onSubmit: async ({ value }) => {
      report('')
      try {
        if (reagent) {
          const lot = await api.registerReagent({
            name: value.name,
            reagent_type: value.type,
            lot_number: value.identifier,
            expires_on: value.end,
          })
          saved('Registered reagent lot ' + lot.lot_number + '.')
        } else {
          const dates = {
            calibrated_on: value.date,
            calibration_expires_on: value.end,
          }
          const result = instrument
            ? await api.updateCalibration(instrument.id, dates)
            : await api.registerInstrument({
                ...dates,
                instrument_type: value.type,
                instrument_id: value.identifier,
              })
          saved(
            (instrument
              ? 'Updated calibration for '
              : 'Registered instrument ') +
              result.instrument_id +
              '.',
          )
        }
      } catch (e) {
        report(errorMessage(e))
      }
    },
  })
  useNavigationGuard(() => form.state.isSubmitting)
  function field(name: keyof typeof form.state.values, title: string) {
    const date = name === 'date' || name === 'end'
    return (
      <form.Field name={name}>
        {(f) => (
          <label className="block font-medium">
            {title}
            <Input
              className="mt-1.5 font-normal"
              type={date ? 'date' : 'text'}
              name={name}
              required
              maxLength={name === 'identifier' ? 80 : 100}
              list={name === 'type' ? 'types' : undefined}
              value={f.state.value}
              onChange={(e) => f.handleChange(e.target.value)}
            />
          </label>
        )}
      </form.Field>
    )
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !form.state.isSubmitting) close()
      }}
    >
      <DialogContent className="sm:max-w-md p-6 max-h-[90dvh] overflow-auto">
        <DialogTitle>{action}</DialogTitle>
        <DialogDescription>
          {instrument
            ? instrument.instrument_id + ' · ' + instrument.instrument_type
            : reagent
              ? 'Record the lot number and expiration date.'
              : 'Record the equipment ID and its calibration period.'}
        </DialogDescription>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {reagent && field('name', 'Reagent name')}
          {!instrument && (
            <>
              {field('type', reagent ? 'Reagent type' : 'Instrument type')}
              <datalist id="types">
                {types.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
              {field('identifier', reagent ? 'Lot number' : 'Instrument ID')}
            </>
          )}
          {!reagent && field('date', 'Calibration date')}
          {field('end', reagent ? 'Expiration date' : 'Valid through')}
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(saving) => (
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={close}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button disabled={saving} type="submit">
                  {saving ? 'Saving…' : action}
                </Button>
              </DialogFooter>
            )}
          </form.Subscribe>
        </form>
      </DialogContent>
    </Dialog>
  )
}
