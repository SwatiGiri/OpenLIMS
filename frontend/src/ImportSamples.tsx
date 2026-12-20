import { usePendingWrite } from './navigationGuard'
import { useEffect, useRef, useState } from 'react'
import { SampleEntry } from './SampleEntry'
import { Download, X } from 'lucide-react'
import { api, errorMessage } from './api'
import type { Sample, SamplePreview } from './api'

export function ImportSamples({
  onClose,
  onSaved,
}: {
  onSaved: () => void
  onClose: (saved: Sample[], assign: boolean) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [excel, setExcel] = useState(false)
  const [rows, setRows] = useState<SamplePreview[]>([])
  const [saved, setSaved] = useState<Sample[]>([])
  const save = usePendingWrite()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [issuesOnly, setIssuesOnly] = useState(false)
  const issues = rows.filter((row) => row.errors.length || !row.sample)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  async function preview(file?: File | string[][]) {
    setRows([])
    setError('')
    if (!file) return
    if (
      !Array.isArray(file) &&
      (!/\.xlsx$/i.test(file.name) || file.size > 2 * 1024 * 1024)
    ) {
      setError('Choose an Excel .xlsx file up to 2 MB.')
      return
    }
    setBusy('Checking samples…')
    try {
      const result = await (Array.isArray(file)
        ? api.validateSamples(file)
        : api.previewSamples(file))
      setRows(result)
      setIssuesOnly(result.some((row) => row.errors.length))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  async function register() {
    if (busy || !rows.length || issues.length) return
    setBusy('Registering samples…')
    setError('')
    try {
      setSaved(
        await save(() => api.importSamples(rows.map((row) => row.sample!))),
      )
      onSaved()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  return (
    <dialog
      className="import-dialog"
      ref={dialog}
      aria-labelledby="import-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose(saved, false)
      }}
    >
      <div className="new-sample-form">
        <div className="dialog-heading">
          <div>
            <h2 id="import-title">Add multiple samples</h2>
            <p>Register up to 1,000 samples together. Review before saving.</p>
          </div>
          <button
            className="icon-button"
            aria-label="Close import"
            disabled={!!busy}
            onClick={() => onClose(saved, false)}
          >
            <X size={20} />
          </button>
        </div>
        {saved.length ? (
          <>
            <div role="status" className="bulk-summary">
              <strong>Registered {saved.length} successfully.</strong>
              <p>
                These samples are unassigned. You can choose a workflow now or
                return to them later.
              </p>
            </div>
            <div className="dialog-actions">
              <button
                className="button secondary"
                onClick={() => onClose(saved, false)}
              >
                Done
              </button>
              <button
                className="button primary"
                onClick={() => onClose(saved, true)}
              >
                Assign workflow
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="entry-tabs">
              {['Enter in OpenLIMS', 'Upload Excel'].map((title, i) => (
                <button
                  className="button secondary"
                  key={title}
                  aria-pressed={excel === !!i}
                  disabled={!!busy}
                  onClick={() => {
                    if (excel !== !!i) {
                      setExcel(!!i)
                      setRows([])
                      setError('')
                    }
                  }}
                >
                  {title}
                </button>
              ))}
            </div>
            <div hidden={excel || !!rows.length}>
              <SampleEntry onReview={preview} busy={!!busy} />
            </div>
            {excel && (
              <>
                <div className="bulk-summary">
                  <a
                    className="template-link"
                    href="/sample-template.xlsx"
                    download
                  >
                    <Download size={16} /> Download Excel template
                  </a>
                  <p>
                    Start on row 7. Enter a unique sample ID as text, sample
                    type and container. Expiration date is optional. Paste
                    values only.
                  </p>
                </div>
                <label>
                  Sample sheet (.xlsx, up to 2 MB)
                  <input
                    type="file"
                    accept=".xlsx"
                    disabled={!!busy}
                    onChange={(event) => void preview(event.target.files?.[0])}
                  />
                </label>
              </>
            )}
            {busy && <div role="status">{busy}</div>}
            {error && (
              <div role="alert" className="notice error">
                {error}
              </div>
            )}
            {!!rows.length && (
              <>
                <div className="import-summary">
                  <strong role="status">
                    {rows.length - issues.length} of {rows.length} ready
                  </strong>
                  {!!issues.length && (
                    <button
                      className="text-button"
                      onClick={() => setIssuesOnly((value) => !value)}
                    >
                      {issuesOnly
                        ? 'Show all rows'
                        : 'Show issues only (' + issues.length + ')'}
                    </button>
                  )}
                </div>
                {!!issues.length && (
                  <p className="sample-help">
                    {excel
                      ? 'Fix the flagged rows in Excel and choose the corrected file.'
                      : 'Edit the flagged rows and review again.'}{' '}
                    Nothing has been saved.
                  </p>
                )}
                <div className="import-preview" tabIndex={0}>
                  <table aria-label="Sample preview">
                    <thead>
                      <tr>
                        {[
                          'Row',
                          'Sample ID',
                          'Sample type',
                          'Container',
                          'Expires',
                          'Validation',
                        ].map((label) => (
                          <th key={label}>{label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(issuesOnly ? issues : rows).map(
                        ({ row, errors, values, sample }) => (
                          <tr key={row}>
                            <td>{row}</td>
                            {(sample && !errors.length
                              ? [
                                  sample.accession,
                                  sample.sample_type,
                                  sample.container_type,
                                  sample.expires_on,
                                ]
                              : values
                            ).map((value, index) => (
                              <td key={index}>{value || '—'}</td>
                            ))}
                            <td className={errors.length ? 'row-error' : ''}>
                              {errors.join(' ') || 'Ready'}
                            </td>
                          </tr>
                        ),
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            {(excel || !!rows.length) && (
              <div className="dialog-actions">
                <button
                  className="button secondary"
                  disabled={!!busy}
                  onClick={() => {
                    if (excel) onClose([], false)
                    else {
                      setRows([])
                      setError('')
                    }
                  }}
                >
                  {excel ? 'Cancel' : 'Edit rows'}
                </button>
                <button
                  className="button primary"
                  disabled={!!busy || !rows.length || !!issues.length}
                  onClick={register}
                >
                  Register {rows.length || ''}{' '}
                  {rows.length === 1 ? 'sample' : 'samples'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </dialog>
  )
}
