import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, RefreshCw } from 'lucide-react'
import { request, errorMessage } from './api'
import { usePendingWrite } from './navigationGuard'
import { Button } from './system/ui/button'
import { Card } from './system/ui/card'
import { Input } from './system/ui/input'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from './system/ui/sheet'

type Endpoint = {
  id: string
  name: string
  url: string
  active: boolean
  revision: number
  tested: boolean
  last_success: string | null
  failures: number
  events: string[]
  workflow_code: string | null
  sample_type: string | null
  max_attempts: number
}
type Delivery = {
  id: number
  name: string
  status: string
  event_type: string
  subject: string
  occurred_at: string
  next_at: string | null
  error: string | null
  response_code: number | null
  attempts: number
}
type Detail = Delivery & {
  payload: object
  history: { attempted_at: string; error: string | null; response_code: number | null }[]
}
type Change = { id: number; created_at: string; actor: string; endpoint: string; action: string; details: object }
const date = (value: string) => new Date(value).toLocaleString()
const selectStyle = 'rounded-lg border bg-background px-2 h-8 text-sm max-w-full'
const statuses = ['pending', 'processing', 'delivered', 'retrying', 'dead_letter']
const label = (value: string) => value === 'dead_letter' ? 'Failed' : value.charAt(0).toUpperCase() + value.slice(1)

function useHooks<T>(path: string, enabled = true, live = false) {
  return useQuery({
    queryKey: ['webhooks', path],
    queryFn: ({ signal }) => request<T>('/webhooks' + path, { signal }),
    enabled, refetchInterval: live ? 10000 : false,
    gcTime: 0,
  })
}

export default function Integrations() {
  const client = useQueryClient()
  const save = usePendingWrite()
  const [editor, edit] = useState<Endpoint | 'new' | null>(null)
  const [secret, reveal] = useState('')
  const [selection, select] = useState<number>()
  const [destination, filter] = useState('')
  const [status, setStatus] = useState('')
  const [before, page] = useState<number>()
  const [audit, showAudit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, notify] = useState('')
  const [failure, fail] = useState('')
  const endpoints = useHooks<Endpoint[]>('', true, true)
  const types = useHooks<string[]>('/event-types')
  const params = new URLSearchParams()
  if (status) params.set('status', status)
  if (destination) params.set('endpoint', destination)
  if (before) params.set('before', String(before))
  const deliveries = useHooks<Delivery[]>('/deliveries?' + params, !audit, !before)
  const changes = useHooks<Change[]>('/audit', audit)
  const detail = useHooks<Detail>('/deliveries/' + selection, !!selection, true)
  const current = detail.data
  const existing = editor === 'new' ? null : editor
  const refresh = () => client.invalidateQueries({ queryKey: ['webhooks'] })
  const error = endpoints.error || types.error || (audit ? changes.error : deliveries.error)
  async function write(path: string, success: string, body?: object, method = 'POST') {
    if (busy) return
    setBusy(true)
    fail('')
    notify('')
    try {
      const result = await save(() => request<{ secret?: string }>('/webhooks' + path, {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      }))
      edit(null)
      select(undefined)
      if (result.secret) reveal(result.secret)
      notify(success)
      page(undefined)
      await refresh()
    } catch (err) {
      if (method === 'PATCH') await refresh()
      fail(errorMessage(err))
    } finally { setBusy(false) }
  }
  const warning = failure && <p role="alert" className="text-destructive">{failure}</p>
  return <div className="space-y-5 text-sm">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-[26px] font-semibold tracking-tight">Integrations</h1>
        <p className="text-muted-foreground">Outbound webhooks · <Link className="text-primary underline" to="/instrument-runs">Manage inbound sources and runs</Link></p>
      </div>
      <Button disabled={busy || !types.data} onClick={() => { fail(''); edit('new') }}><Plus />Add endpoint</Button>
    </header>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{errorMessage(error)} <Button variant="outline" onClick={() => refresh()}>Retry</Button></p>}
    {!editor && !selection && warning}
    <Card className="gap-0 py-0 divide-y">
      {endpoints.isLoading && <p className="p-5">Loading endpoints…</p>}
      {endpoints.data?.length === 0 && <p className="p-5">Add a receiving application and choose the events it should receive.</p>}
      {endpoints.data?.map(h => <section key={h.id} className="flex flex-wrap justify-between items-center gap-3 p-4">
        <div className="min-w-0 space-y-1">
          <h2 className="font-semibold break-words">{h.name} <span className="ml-2 text-xs font-normal text-muted-foreground">{h.active ? 'Enabled' : h.tested ? 'Disabled' : 'Test required'} · {h.events.length} subscriptions</span></h2>
          <p className="text-muted-foreground break-all">{h.url}</p>
          <p className="text-xs">{h.last_success ? 'Last success · '+date(h.last_success) : 'No successful deliveries yet'}
            {h.failures > 0 && <span className="text-destructive"> · {h.failures} failed or retrying</span>}
          </p>
          <p className="text-xs">{h.workflow_code || 'All workflows'} · {h.sample_type || 'All sample types'} · {h.max_attempts} attempts</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={() => {
            filter(h.id); setStatus(''); showAudit(false)
            void write('/'+h.id+'/test','Test event queued. Check delivery history for the response.')
          }}>Send test</Button>
          <Button variant="outline" disabled={busy} onClick={() => { fail(''); edit(h) }}>Edit</Button>
          <Button variant="outline" disabled={busy} onClick={() => {
            if (confirm('Rotate the signing secret for '+h.name+'? The current key will work for another 24 hours. Any older key will expire immediately.'))
              void write('/'+h.id+'/rotate-secret','Signing secret rotated.')
          }}>Rotate secret</Button>
          <Button variant="outline" disabled={busy || (!h.active && !h.tested)} onClick={() => {
            if (confirm(h.active ? 'Pause queued deliveries and skip new events for '+h.name+'? Requests already in progress may finish.' : 'Enable event delivery to '+h.name+'?'))
              void write('/'+h.id+(h.active?'/disable':'/enable'),'Endpoint updated.')
          }}>{h.active?'Disable':'Enable'}</Button>
        </div>
      </section>)}
    </Card>
    <div className="flex items-center flex-wrap gap-2">
      <h2 className="font-semibold text-lg mr-auto">{audit?'Configuration history':'Delivery history'}</h2>
      <Button variant="outline" onClick={() => showAudit(!audit)}>{audit?'View deliveries':'View configuration history'}</Button>
      <Button variant="outline" aria-label="Refresh history" onClick={() => refresh()}><RefreshCw /></Button>
    </div>
    {audit ? <Card className="divide-y gap-0 py-0">
      {changes.data?.length===0 && <p className="p-4">No configuration changes yet.</p>}
      {changes.data?.map(a => <details key={a.id} className="p-4">
        <summary className="cursor-pointer">{date(a.created_at)} · {a.actor} · {a.endpoint} · {a.action}</summary>
        <pre className="mt-2 overflow-auto text-xs">{JSON.stringify(a.details,null,2)}</pre>
      </details>)}
    </Card> : <>
      <div className="flex flex-wrap gap-2">
        <select className={selectStyle} aria-label="Endpoint" value={destination} onChange={e=>{filter(e.target.value); page(undefined)}}>
          <option value="">All endpoints</option>
          {endpoints.data?.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}
        </select>
        <select className={selectStyle} aria-label="Delivery status" value={status} onChange={e=>{setStatus(e.target.value); page(undefined)}}>
          <option value="">All statuses</option>
          {statuses.map(s=><option key={s} value={s}>{label(s)}</option>)}
        </select>
        {before && <Button variant="outline" onClick={()=>page(undefined)}>Latest</Button>}
      </div>
      <Card className="gap-0 divide-y py-0">
        {deliveries.data?.length===0 && <p className="p-5 text-muted-foreground">No deliveries match these filters.</p>}
        {deliveries.data?.map(d=><button key={d.id} className="grid gap-1 sm:grid-cols-4 p-4 text-left hover:bg-muted/60" onClick={()=>{fail(''); select(d.id)}}>
          <span className="break-words font-medium">{d.event_type}<span className="block text-xs text-muted-foreground">{d.subject}</span></span>
          <span className="break-words">{d.name}</span>
          <span className="text-muted-foreground">{date(d.occurred_at)}</span>
          <span className={d.error?'text-destructive':''}>{label(d.status)} · {d.error || d.response_code || 'Awaiting response'}</span>
        </button>)}
      </Card>
      {deliveries.data?.length===50 && <Button variant="outline" onClick={()=>page(deliveries.data?.at(-1)?.id)}>Older deliveries</Button>}
    </>}
    <Sheet open={!!editor} onOpenChange={open=>{if (!open && !busy) {edit(null);fail('')}}}>
      <SheetContent className="overflow-auto data-[side=right]:w-full">
        <SheetHeader><SheetTitle>{existing?'Edit endpoint':'Add endpoint'}</SheetTitle>
          <SheetDescription>Use a public HTTPS receiver. A different URL requires a new endpoint.</SheetDescription>
        </SheetHeader>
        {editor && <form className="px-5 pb-6 space-y-4" onSubmit={e=>{
          e.preventDefault()
          const fields=new FormData(e.currentTarget)
          const events=fields.getAll('events')
          if (!events.length) return fail('Select at least one event.')
          void write(existing?'/'+existing.id:'','Endpoint saved.',{
            name:fields.get('name'), ...(existing ? {revision:existing.revision} : {url:fields.get('url')}),
            max_attempts:Number(fields.get('attempts')),events,
            workflow_code:fields.get('workflow')||null,sample_type:fields.get('sample')||null,
          },existing?'PATCH':'POST')
        }}>
          <label className="block">Application name<Input required name="name" maxLength={100} defaultValue={existing?.name}/></label>
          <label className="block">Endpoint URL<Input required disabled={!!existing} name="url" type="url" placeholder="https://example.org/webhooks" defaultValue={existing?.url}/></label>
          <fieldset className="space-y-2"><legend className="font-medium">Events</legend>
            {types.data?.map(t=><label key={t} className="flex items-center gap-2">
              <input type="checkbox" name="events" value={t} defaultChecked={existing?.events.includes(t)}/>{t}
            </label>)}
          </fieldset>
          <label className="block">Workflow code<Input name="workflow" placeholder="All workflows" defaultValue={existing?.workflow_code||''}/></label>
          <label className="block">Sample type<select className={selectStyle+' block w-full'} name="sample" defaultValue={existing?.sample_type||''}>
            <option value="">All sample types</option>
            {['blood','plasma','tissue','other'].map(t=><option key={t}>{t}</option>)}
          </select></label>
          <p className="text-muted-foreground text-xs">Filters must match exactly. A workflow filter excludes registrations. A sample type filter excludes batch and workflow events. Changes affect future events.</p>
          <label className="block">Maximum attempts (1–8)<Input type="number" name="attempts" min={1} max={8} required defaultValue={existing?.max_attempts??8}/></label>
          {warning}<Button disabled={busy}>Save endpoint</Button>
        </form>}
      </SheetContent>
    </Sheet>
    <Sheet open={!!secret} onOpenChange={open=>{if(!open)reveal('')}}>
      <SheetContent><SheetHeader><SheetTitle>Signing secret</SheetTitle>
        <SheetDescription>Save this secret in the receiving application now. It is shown only once. For a new endpoint, send a test and confirm receipt before enabling delivery.</SheetDescription></SheetHeader>
        <code className="p-5 break-all select-all">{secret}</code>
        <Button className="mx-5" onClick={()=>reveal('')}>Done</Button>
      </SheetContent>
    </Sheet>
    <Sheet open={!!selection} onOpenChange={open=>{if(!open){select(undefined);fail('')}}}>
      <SheetContent className="overflow-auto data-[side=right]:w-full">
        <SheetHeader><SheetTitle>Delivery #{selection}</SheetTitle>
          <SheetDescription>{current?.name} · {current?.event_type}</SheetDescription></SheetHeader>
        {detail.error && <p role="alert">{errorMessage(detail.error)}</p>}
        {current && <div className="px-5 space-y-4 pb-5">
          <p>{label(current.status)} · {current.attempts} attempts</p>
          {current.status==='retrying' && current.next_at && <p>Retry scheduled for {date(current.next_at)}</p>}
          {['dead_letter','retrying'].includes(current.status) && <Button disabled={busy} onClick={()=>void write('/deliveries/'+current.id+'/retry','Delivery queued again.')}>Retry now</Button>}
          {warning}
          <h3 className="font-semibold">Attempt history</h3>
          {current.history.map((a,i)=><p key={i}>{date(a.attempted_at)} · {a.error||a.response_code}</p>)}
          <h3 className="font-semibold">Event payload</h3>
          <pre className="rounded-lg p-3 bg-muted text-xs whitespace-pre-wrap break-all">{JSON.stringify(current.payload,null,2)}</pre>
        </div>}
      </SheetContent>
    </Sheet>
  </div>
}
