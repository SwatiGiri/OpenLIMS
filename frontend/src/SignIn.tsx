import { ArrowRight } from 'lucide-react'
import { useForm } from '@tanstack/react-form'
import { useState } from 'react'
import { api, errorMessage, type Account } from './api'
import { Input } from './system/ui/input'
import { Button } from './system/ui/button'
import { Card, CardContent } from './system/ui/card'

import { Brand } from './Brand'
export function SignIn({
  onSignedIn,
}: {
  onSignedIn: (user: Account) => void
}) {
  const [error, report] = useState('')
  const form = useForm({
    defaultValues: { email: '', password: '' },
    onSubmit: async ({ value }) => {
      report('')
      try {
        onSignedIn(await api.login({ ...value, email: value.email.trim() }))
      } catch (e) {
        report(errorMessage(e))
      }
    },
  })
  return (
    <main className="grid min-h-dvh place-items-center bg-muted/70 p-4">
      <Card className="w-full max-w-[392px] py-8 shadow-sm">
        <CardContent className="px-8">
          <Brand />
          <h1 className="mt-8 mb-6 text-[24px] font-semibold tracking-tight">
            Sign in
          </h1>
          <form
            className="space-y-5"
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
            {(['email', 'password'] as const).map((name) => (
              <form.Field key={name} name={name}>
                {(field) => (
                  <label className="block font-medium">
                    {name === 'email' ? 'Email' : 'Password'}
                    <Input
                      name={name}
                      autoComplete={
                        name === 'password' ? 'current-password' : 'username'
                      }
                      type={name}
                      required
                      className="mt-2 h-10 font-normal"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                      maxLength={name === 'email' ? 254 : 128}
                    />
                  </label>
                )}
              </form.Field>
            ))}
            <form.Subscribe selector={(state) => state.isSubmitting}>
              {(busy) => (
                <Button className="w-full h-10" disabled={busy}>
                  {busy ? 'Signing in…' : 'Sign in'} <ArrowRight />
                </Button>
              )}
            </form.Subscribe>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
