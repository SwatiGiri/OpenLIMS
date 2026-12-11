import { ArrowRight, FlaskConical } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, errorMessage } from './api'
import type { Account } from './api'

export function Brand() {
  return (
    <div className="brand">
      <span className="brand-symbol"><FlaskConical size={23} strokeWidth={1.8} aria-hidden="true" /></span>
      <span>Open<span className="brand-lims">LIMS</span></span>
    </div>
  )
}

export function SignIn({ onSignedIn }: { onSignedIn: (user: Account) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      onSignedIn(await api.login({
        email: String(data.get('email')),
        password: String(data.get('password')),
      }))
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="sign-in">
      <div className="sign-in-card panel">
        <Brand />
        <form className="account-form" onSubmit={submit}>
          <h1>Sign in</h1>
          {error && <div className="notice error" role="alert">{error}</div>}
          <label>Email<input type="email" name="email" autoComplete="username" required maxLength={254} /></label>
          <label>Password<input type="password" name="password" autoComplete="current-password" required maxLength={128} /></label>
          <button className="button primary" disabled={busy} type="submit">{busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={15} aria-hidden="true" /></button>
        </form>
      </div>
    </main>
  )
}
