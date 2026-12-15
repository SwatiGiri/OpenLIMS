import type { SearchTarget } from './search'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api, errorMessage, roleNames } from './api'
import type { Account, Role } from './api'

export function Users({ currentUser, target }: { target?: SearchTarget; currentUser: Account }) {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    api.accounts(controller.signal)
      .then((users) => { if (!controller.signal.aborted) setAccounts(users) })
      .catch((error) => { if (!controller.signal.aborted) setLoadError(errorMessage(error)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [refresh])

  async function save(action: () => Promise<Account>, message: (user: Account) => string) {
    setSaving(true)
    setActionError('')
    setFeedback('')
    try {
      const account = await action()
      setAccounts((users) => [
        ...users.filter((user) => user.id !== account.id),
        account,
      ].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id))
      setFeedback(message(account))
      return true
    } catch (error) {
      setActionError(errorMessage(error))
      return false
    } finally {
      setSaving(false)
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const saved = await save(() => api.createAccount({
      name: String(data.get('name')),
      email: String(data.get('email')),
      password: String(data.get('password')),
      role: data.get('role') as Role,
    }), (user) => user.name + '’s account was created.')
    if (saved) form.reset()
  }

  if (loading) return <div className="panel empty" role="status">Loading users…</div>
  if (loadError) return <div className="notice error" role="alert">{loadError}<button type="button" className="text-button" onClick={() => {
    setLoadError('')
    setLoading(true)
    setRefresh((count) => count + 1)
  }}>Retry</button></div>

  return (
    <>
      {actionError && <div className="notice error" role="alert">{actionError}</div>}
      {feedback && <p className="notice success" role="status">{feedback}</p>}
      <div className="workspace accounts-workspace">
        <section className="panel account-list" aria-labelledby="accounts-title">
          <div className="panel-heading"><h2 id="accounts-title">Accounts</h2><span className="count">{accounts.length}</span></div>
          <ul>
            {accounts.map((account) => (
              <li {...target?.('user', account.id)} key={account.id + ':' + account.role}>
                <div className="account-identity">
                  <strong>{account.name}</strong><small>{account.email}</small>
                </div>
                {account.id === currentUser.id
                  ? <span className="role-badge">{roleNames[account.role]} · You</span>
                  : <RoleForm account={account} saving={saving} onSave={(role) => {
                    void save(() => api.updateRole(account.id, role), (user) => user.name + '’s role was updated.')
                  }} />}
              </li>
            ))}
          </ul>
        </section>
        <section className="panel account-create" aria-labelledby="new-account-title">
          <div className="panel-heading"><h2 id="new-account-title">New account</h2></div>
          <form className="account-form" onSubmit={create}>
            <label>Full name<input name="name" required maxLength={100} /></label>
            <label>Email<input name="email" type="email" required maxLength={254} /></label>
            <label>Password<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /><small>Use at least 12 characters.</small></label>
            <label>Role<select name="role" defaultValue="lab_user"><RoleOptions /></select></label>
            <button className="button primary" type="submit" disabled={saving}>Create account</button>
          </form>
        </section>
      </div>
    </>
  )
}

function RoleForm({ account, saving, onSave }: { account: Account; saving: boolean; onSave: (role: Role) => void }) {
  const [role, setRole] = useState(account.role)
  return (
    <form className="account-role-form" onSubmit={(event) => {
      event.preventDefault()
      onSave(role)
    }}>
      <select aria-label={account.name + ' role'} value={role} onChange={(event) => setRole(event.target.value as Role)} disabled={saving}><RoleOptions /></select>
      <button className="button secondary" type="submit" disabled={saving || role === account.role}>Save</button>
    </form>
  )
}

function RoleOptions() {
  return Object.entries(roleNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)
}
