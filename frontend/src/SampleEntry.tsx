import { useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { containers, sampleTypes } from './Samples'

const fields = ['Sample ID', 'Sample type', 'Container', 'Expiration date']
const blank = () => ['', '', '', '']

export function SampleEntry({ onReview, busy }: {
  onReview: (entries: string[][]) => void
  busy: boolean
}) {
  const paste = useRef<HTMLTextAreaElement>(null)
  const [entries, setEntries] = useState<string[][]>([])
  const [defaults, setDefaults] = useState(blank)
  const [first, setFirst] = useState('')
  const [count, setCount] = useState('2')
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const size = 25
  const offset = page * size

  function append(rows: string[][]) {
    if (entries.length + rows.length > 1000) return setError('Add up to 1,000 samples at a time.')
    setError('')
    setPage(Math.floor(entries.length / size))
    setEntries([...entries, ...rows])
  }

  function generate() {
    const n = Number(count)
    if (!Number.isInteger(n) || n < 1 || n > 1000) return setError('Choose a count from 1 to 1,000.')
    const id = first.trim()
    const sequence = id.match(/^(.*?)([0-9]+)$/)
    if (id && !sequence && n > 1) return setError('End the first ID with digits, such as OL-001, or leave it blank.')
    append(Array.from({ length: n }, (_, i) => {
      const next = sequence ? sequence[1] + String(BigInt(sequence[2]) + BigInt(i)).padStart(sequence[2].length, '0') : id
      return [next, '', '', '']
    }))
    setFirst('')
  }

  function field(column: number, index = -1) {
    const shared = index === -1
    const value = (shared ? defaults : entries[index])[column]
    const label = shared ? 'Default ' + fields[column] : fields[column] + ' row ' + (index + 1)
    function update(next: string) {
      const row = [...(shared ? defaults : entries[index])]
      row[column] = next
      if (shared) setDefaults(row)
      else setEntries(entries.map((entry, i) => i === index ? row : entry))
    }
    if (column === 1 || column === 2) {
      const choices: Record<string, string> = column === 1 ? sampleTypes : containers
      return <select aria-label={label} value={value} onChange={event => update(event.target.value)}>
        <option value="">{!shared && defaults[column] ? choices[defaults[column]] + ' (default)' : 'Choose…'}</option>
        {value && !Object.hasOwn(choices, value) && <option value={value}>{value}</option>}
        {Object.entries(choices).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    }
    return <input aria-label={label} type={shared ? 'date' : 'text'} value={value}
      placeholder={column ? defaults[column] || 'YYYY-MM-DD' : 'Sample ID'}
      onChange={event => update(event.target.value)} />
  }

  return <fieldset className="entry-fields" disabled={busy}>
    <div className="entry-grid">
      {[1, 2, 3].map(column => <label key={column}>{fields[column]}{column === 3 && ' (optional)'}{field(column)}</label>)}
    </div>
    <p className="sample-help">These defaults fill blank cells. Change any row individually. Use a dash for no expiration date.</p>
    <div className="entry-grid">
      <label>First ID (optional)<input value={first} maxLength={40} placeholder="e.g. OL-001" onChange={e => setFirst(e.target.value)} /></label>
      <label>Number of samples<input type="number" min={1} max={1000} value={count} onChange={e => setCount(e.target.value)} /></label>
      <button className="button secondary" onClick={generate}>Add rows</button>
    </div>
    <details>
      <summary>Paste sample IDs or rows</summary>
      <label>One ID per line, optionally followed by tab-separated type, container and expiration date
        <textarea ref={paste} rows={4} placeholder="Paste here" />
      </label>
      <button className="button secondary" onClick={() => {
        const input = paste.current!
        const data = input.value.split(/\r?\n/).filter(line => line.trim()).map(line => line.split('\t').map(v => v.trim()))
        if (!data.length || data.some(row => row.length > 4)) return setError('Paste one to four columns without headers.')
        if (data.length + entries.length <= 1000) input.value = ''
        append(data.map(([id, type, container, date]) => [id, type?.toLowerCase() || '',
          container?.toLowerCase().replace('96-well plate', '96-well-plate') || '', date || '']))
      }}>Add pasted rows</button>
    </details>
    {error && <div className="notice error" role="alert">{error}</div>}
    {!!entries.length && <>
      <div className="import-summary">
        <strong>Rows {offset + 1}–{Math.min(entries.length, offset + size)} of {entries.length}</strong>
        {entries.length > size && <div>
          <button className="text-button" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
          <button className="text-button" disabled={offset + size >= entries.length} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </div>
      <div className="import-preview"><table aria-label="Edit samples">
        <thead><tr><th>Row</th>{fields.map(name => <th key={name}>{name}</th>)}<th /></tr></thead>
        <tbody>{entries.slice(offset, offset + size).map((_, i) => {
          const index = offset + i
          return <tr key={index}><td>{index + 1}</td>
            {fields.map((name, column) => <td key={name}>{field(column, index)}</td>)}
            <td><button aria-label={'Remove row ' + (index + 1)} className="icon-button" onClick={() => {
              setEntries(entries.filter((_, n) => n !== index))
              if (offset && offset === entries.length - 1) setPage(page - 1)
            }}><Trash2 size={15} /></button></td>
          </tr>
        })}</tbody>
      </table></div>
    </>}
    <div className="dialog-actions">
      <button className="button primary" disabled={!entries.length} onClick={() => {
        const values = entries.map(row => row.map((v, i) => i === 3 && v.trim() === '-' ? '' : v.trim() || defaults[i]))
        const invalid = values.findIndex(row => row.some(v => v.length > 120))
        if (invalid >= 0) return setError('Shorten the value in row ' + (invalid + 1) + ' to 120 characters or fewer.')
        setError('')
        onReview(values)
      }}>Review samples</button>
    </div>
  </fieldset>
}
