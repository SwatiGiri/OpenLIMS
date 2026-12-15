import type { SearchTarget } from './search'
import { FlaskConical, Microscope, Plus, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api, errorMessage } from './api'
import type { Instrument, ReagentLot } from './api'

type InventoryEdit = { kind: 'reagent' | 'instrument' } | { kind: 'calibration'; instrument: Instrument }

const inventoryDateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
})

export function formatInventoryDate(date: string) {
  return inventoryDateFormat.format(new Date(date + 'T00:00:00Z'))
}

function InventoryStatus({ active, inactiveLabel }: { active: boolean; inactiveLabel: string }) {
  return <span className={'status ' + (active ? 'status-completed' : 'status-failed')}>
    <span />{active ? 'Active' : inactiveLabel}
  </span>
}

export function Inventory({ canRegister, target }: { target?: SearchTarget; canRegister: boolean }) {
  const [reagents, setReagents] = useState<ReagentLot[]>([])
  const [instruments, setInstruments] = useState<Instrument[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [search, setSearch] = useState('')
  const [edit, setEdit] = useState<InventoryEdit | null>(null)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setLoadError('')
    Promise.all([api.reagents(controller.signal), api.instruments(controller.signal)])
      .then(([lots, equipment]) => {
        if (controller.signal.aborted) return
        setReagents(lots)
        setInstruments(equipment)
      })
      .catch((error) => { if (!controller.signal.aborted) setLoadError(errorMessage(error)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [refresh])

  useEffect(() => {
    if (target) setSearch('')
  }, [target])

  function startEdit(next: InventoryEdit) {
    setFeedback('')
    setEdit(next)
  }

  if (loading) return <div className="panel empty" role="status">Loading inventory…</div>
  if (loadError) return <div className="notice error" role="alert">{loadError}
    <button className="text-button" type="button" onClick={() => setRefresh((count) => count + 1)}>Retry</button>
  </div>

  const query = search.trim().toLowerCase()
  const matches = (...values: string[]) => values.some((value) => value.toLowerCase().includes(query))
  const visibleReagents = reagents.filter((lot) => matches(lot.name, lot.reagent_type, lot.lot_number))
  const visibleInstruments = instruments.filter((instrument) => matches(instrument.instrument_id, instrument.instrument_type))

  return (
    <>
      {feedback && <p className="notice success" role="status">{feedback}</p>}
      <label className="search inventory-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label="Search inventory" placeholder="Search by name, lot, ID, or type"
          value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      <div className="workspace inventory-workspace">
        <section className="panel" aria-labelledby="reagent-lots-title">
          <div className="panel-heading inventory-heading">
            <FlaskConical size={18} aria-hidden="true" />
            <h2 id="reagent-lots-title">Reagent lots</h2>
            <span className="count">{visibleReagents.length}</span>
            {canRegister && <button className="button secondary" type="button" onClick={() => startEdit({ kind: 'reagent' })}>
              <Plus size={15} aria-hidden="true" /> Register lot
            </button>}
          </div>
          {visibleReagents.length ? <ul className="inventory-list">
            {visibleReagents.map((lot) => <li {...target?.('reagent', lot.id)} key={lot.id}>
              <div className="inventory-identity">
                <strong>{lot.name}</strong>
                <small>{lot.reagent_type} · Lot {lot.lot_number}</small>
                <small>Expires <time dateTime={lot.expires_on}>{formatInventoryDate(lot.expires_on)}</time></small>
              </div>
              <InventoryStatus active={lot.active} inactiveLabel="Expired" />
            </li>)}
          </ul> : <p className="empty">{query ? 'No matching reagent lots' : 'No reagent lots registered'}</p>}
        </section>
        <section className="panel" aria-labelledby="instruments-title">
          <div className="panel-heading inventory-heading">
            <Microscope size={18} aria-hidden="true" />
            <h2 id="instruments-title">Instruments</h2>
            <span className="count">{visibleInstruments.length}</span>
            {canRegister && <button className="button secondary" type="button" onClick={() => startEdit({ kind: 'instrument' })}>
              <Plus size={15} aria-hidden="true" /> Register instrument
            </button>}
          </div>
          {visibleInstruments.length ? <ul className="inventory-list">
            {visibleInstruments.map((instrument) => <li {...target?.('instrument', instrument.id)} key={instrument.id}>
              <div className="inventory-identity">
                <strong>{instrument.instrument_id}</strong>
                <small>{instrument.instrument_type}</small>
                <small>Calibrated <time dateTime={instrument.calibrated_on}>{formatInventoryDate(instrument.calibrated_on)}</time>
                  {' · Valid through '}<time dateTime={instrument.calibration_expires_on}>{formatInventoryDate(instrument.calibration_expires_on)}</time>
                </small>
              </div>
              <div className="inventory-actions">
                <InventoryStatus active={instrument.active} inactiveLabel="Inactive" />
                {canRegister && <button className="button secondary" type="button" onClick={() => startEdit({ kind: 'calibration', instrument })}
                  aria-label={'Update calibration for ' + instrument.instrument_id}>Update calibration</button>}
              </div>
            </li>)}
          </ul> : <p className="empty">{query ? 'No matching instruments' : 'No instruments registered'}</p>}
        </section>
      </div>
      {edit && <InventoryDialog edit={edit} onClose={() => setEdit(null)} onSaved={(message) => {
        setEdit(null)
        setFeedback(message)
        setSearch('')
        setRefresh((count) => count + 1)
      }} reagentTypes={[...new Set(reagents.map((lot) => lot.reagent_type))]}
      instrumentTypes={[...new Set(instruments.map((instrument) => instrument.instrument_type))]} />}
    </>
  )
}

function InventoryDialog({ edit, onClose, onSaved, reagentTypes, instrumentTypes }: {
  edit: InventoryEdit
  onClose: () => void
  onSaved: (message: string) => void
  reagentTypes: string[]
  instrumentTypes: string[]
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const instrument = edit.kind === 'calibration' ? edit.instrument : null
  const action = edit.kind === 'reagent' ? 'Register reagent lot' : instrument ? 'Update calibration' : 'Register instrument'

  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const field = (key: string) => String(data.get(key) ?? '')
    setSaving(true)
    setError('')
    try {
      if (edit.kind === 'reagent') {
        const lot = await api.registerReagent({
          name: field('name'), reagent_type: field('type'), lot_number: field('identifier'), expires_on: field('expires_on'),
        })
        onSaved('Registered reagent lot ' + lot.lot_number + '.')
      } else {
        const dates = { calibrated_on: field('calibrated_on'), calibration_expires_on: field('calibration_expires_on') }
        if (instrument) {
          const updated = await api.updateCalibration(instrument.id, dates)
          onSaved('Updated calibration for ' + updated.instrument_id + '.')
        } else {
          const registered = await api.registerInstrument({ ...dates, instrument_id: field('identifier'), instrument_type: field('type') })
          onSaved('Registered instrument ' + registered.instrument_id + '.')
        }
      }
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="inventory-dialog-title" onCancel={(event) => {
      event.preventDefault()
      if (!saving) onClose()
    }}>
      <form className="new-sample-form" onSubmit={submit}>
        <div className="dialog-heading">
          <div><h2 id="inventory-dialog-title">{action}</h2>
            {instrument && <p>{instrument.instrument_id} · {instrument.instrument_type}</p>}
          </div>
          <button className="icon-button" type="button" aria-label="Close" disabled={saving} onClick={onClose}><X size={21} /></button>
        </div>
        {error && <div className="notice error" role="alert">{error}</div>}
        {edit.kind === 'reagent' && <label>Reagent name<input autoFocus name="name" maxLength={100} required /></label>}
        {!instrument && <>
          <label>{edit.kind === 'reagent' ? 'Reagent type' : 'Instrument type'}
            <input name="type" list="inventory-types" maxLength={100} required />
            <datalist id="inventory-types">
              {(edit.kind === 'reagent' ? reagentTypes : instrumentTypes).map((type) => <option key={type} value={type} />)}
            </datalist>
          </label>
          <label>{edit.kind === 'reagent' ? 'Lot number' : 'Instrument ID'}
            <input autoFocus={edit.kind === 'instrument'} name="identifier" maxLength={80} required />
          </label>
        </>}
        {edit.kind === 'reagent'
          ? <label>Expiration date<input name="expires_on" type="date" required /></label>
          : <div className="form-grid">
            <label>Calibration date<input autoFocus={!!instrument} name="calibrated_on" type="date" defaultValue={instrument?.calibrated_on} required /></label>
            <label>Valid through<input name="calibration_expires_on" type="date" defaultValue={instrument?.calibration_expires_on} required /></label>
          </div>}
        <div className="dialog-actions">
          <button className="button secondary" type="button" disabled={saving} onClick={onClose}>Cancel</button>
          <button className="button primary" type="submit" disabled={saving}>{saving ? 'Saving…' : action}</button>
        </div>
      </form>
    </dialog>
  )
}
