import { usePendingWrite } from './navigationGuard'
import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { ChevronRight, Search, UserPlus } from 'lucide-react'
import { api, errorMessage, roleNames, type Account, type Role } from './api'
import type { SearchTarget } from './search'
import { Avatar, AvatarFallback } from './system/ui/avatar'
import { Badge } from './system/ui/badge'
import { Button } from './system/ui/button'
import { Card } from './system/ui/card'
import { Input } from './system/ui/input'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from './system/ui/select'
import {
  Sheet,
  SheetHeader,
  SheetTitle,
  SheetContent,
  SheetDescription,
} from './system/ui/sheet'

const roles: Role[] = ['lab_user', 'manager', 'admin']
const permissions: Record<Role, string> = {
  lab_user:
    'Receives and processes samples, runs batches and registers inventory.',
  manager:
    'Views lab performance, records and sample history with read-only access.',
  admin: 'Manages user accounts and workflows, and reviews system activity.',
}

function roleOptions() {
  return roles.map((role) => (
    <SelectItem key={role} value={role}>
      {roleNames[role]}
    </SelectItem>
  ))
}

export function Users({
  currentUser,
  target,
}: {
  target?: SearchTarget
  currentUser: Account
}) {
  const navigate = useNavigate()
  const { userId } = useParams({ strict: false })
  const client = useQueryClient()
  const queryKey = ['accounts', currentUser.id]
  const accounts = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.accounts(signal),
    staleTime: 0,
  })
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('all')
  const [creating, setCreating] = useState(false)
  const [feedback, setFeedback] = useState('')

  if (accounts.isPending) return <p role="status">Loading users…</p>
  if (accounts.isError)
    return (
      <div role="alert">
        {errorMessage(accounts.error)}{' '}
        <Button variant="outline" onClick={() => accounts.refetch()}>
          Retry
        </Button>
      </div>
    )

  const selected = accounts.data.find(
    (account) => String(account.id) === userId,
  )
  const query = search.trim().toLowerCase()
  const filtered = accounts.data.filter(
    (account) =>
      (role === 'all' || role === account.role) &&
      (account.name + ' ' + account.email).toLowerCase().includes(query),
  )

  function close() {
    setCreating(false)
    if (userId) void navigate({ to: '/users', replace: true })
  }

  async function saved(account: Account) {
    await client.cancelQueries({ queryKey })
    client.setQueryData<Account[]>(queryKey, (existing = []) =>
      [...existing.filter((user) => user.id !== account.id), account].sort(
        (a, b) => a.name.localeCompare(b.name) || a.id - b.id,
      ),
    )
    setFeedback(
      creating
        ? account.name + '’s account was created.'
        : account.name + '’s role was updated.',
    )
    if (creating) setSearch('')
    if (role !== account.role) setRole('all')
    close()
  }

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-[26px] font-semibold tracking-tight">Users</h1>
        <Button
          onClick={() => {
            setFeedback('')
            setCreating(true)
          }}
        >
          <UserPlus />
          New account
        </Button>
      </header>
      {feedback && (
        <p role="status" className="text-success-foreground">
          {feedback}
        </p>
      )}
      <Card className="pb-0">
        <div className="flex flex-wrap items-center gap-2 px-4">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8"
              aria-label="Search users"
              type="search"
              placeholder="Search by name or email"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <Select value={role} onValueChange={setRole}>
            <SelectTrigger aria-label="Filter by role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All roles</SelectItem>
              {roleOptions()}
            </SelectContent>
          </Select>
          <span className="ml-auto text-muted-foreground tabular-nums text-xs">
            {filtered.length} of {accounts.data.length} users
          </span>
        </div>
        <ul className="divide-y border-t">
          {filtered.map((account) => (
            <li key={account.id} {...target?.('user', account.id)}>
              <Link
                to="/users/$userId"
                params={{ userId: String(account.id) }}
                onClick={() => setFeedback('')}
                className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60 focus-visible:outline-offset-[-2px]"
              >
                <Avatar aria-hidden>
                  <AvatarFallback className="font-medium text-xs">
                    {account.name
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((word) => word[0])
                      .join('')
                      .toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="font-medium truncate">
                    {account.name}
                    {account.id === currentUser.id && (
                      <span className="text-muted-foreground font-normal">
                        {' '}
                        · You
                      </span>
                    )}
                  </div>
                  <div className="truncate text-sm text-muted-foreground">
                    {account.email}
                  </div>
                  <span className="text-muted-foreground text-xs sm:hidden">
                    {roleNames[account.role]}
                  </span>
                </div>
                <Badge
                  variant={
                    account.role === 'admin'
                      ? 'info-light'
                      : account.role === 'manager'
                        ? 'success-light'
                        : 'secondary'
                  }
                  className="hidden sm:inline-flex"
                >
                  {roleNames[account.role]}
                </Badge>
                <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
        {!filtered.length && (
          <div className="pb-6 pt-2 text-center space-y-2">
            <p>No matching users.</p>
            <Button
              variant="outline"
              onClick={() => {
                setSearch('')
                setRole('all')
              }}
            >
              Clear filters
            </Button>
          </div>
        )}
      </Card>
      {(userId || creating) && (
        <AccountSheet
          key={userId ?? 'new'}
          account={selected}
          creating={creating && !userId}
          self={selected?.id === currentUser.id}
          close={close}
          saved={saved}
        />
      )}
    </div>
  )
}

function AccountSheet({
  account,
  creating,
  self,
  close,
  saved,
}: {
  account?: Account
  creating: boolean
  self: boolean
  close: () => void
  saved: (account: Account) => Promise<void>
}) {
  const [error, setError] = useState('')
  const save = usePendingWrite()
  const form = useForm({
    defaultValues: {
      name: '',
      email: '',
      password: '',
      role: account?.role ?? ('lab_user' as Role),
    },
    onSubmit: async ({ value }) => {
      setError('')
      try {
        if (creating)
          await saved(
            await save(() =>
              api.createAccount({
                ...value,
                name: value.name.trim(),
                email: value.email.trim(),
              }),
            ),
          )
        else if (account && !self && account.role !== value.role)
          await saved(await save(() => api.updateRole(account.id, value.role)))
      } catch (e) {
        setError(errorMessage(e))
      }
    },
  })
  return (
    <form.Subscribe selector={(state) => state.isSubmitting}>
      {(busy) => (
        <Sheet
          open
          onOpenChange={(open) => {
            if (!open && !busy) close()
          }}
        >
          <SheetContent
            showCloseButton={!busy}
            className="data-[side=right]:w-full overflow-y-auto gap-0"
          >
            <SheetHeader className="border-b p-5 pr-12">
              <SheetTitle className="text-lg break-words">
                {creating
                  ? 'New account'
                  : (account?.name ?? 'Account not found')}
              </SheetTitle>
              <SheetDescription className="break-all">
                {creating
                  ? 'Create a sign-in for a new team member.'
                  : (account?.email ?? 'This user is unavailable.')}
              </SheetDescription>
            </SheetHeader>
            {(creating || account) && (
              <form
                className="p-5"
                onSubmit={(event) => {
                  event.preventDefault()
                  void form.handleSubmit()
                }}
              >
                <fieldset disabled={busy} className="space-y-5">
                  {creating && (
                    <>
                      <form.Field name="name">
                        {(field) => (
                          <label className="grid gap-1.5 font-medium">
                            Full name
                            <Input
                              required
                              autoComplete="name"
                              maxLength={100}
                              name={field.name}
                              value={field.state.value}
                              onChange={(e) =>
                                field.handleChange(e.target.value)
                              }
                              onBlur={field.handleBlur}
                            />
                          </label>
                        )}
                      </form.Field>
                      <form.Field name="email">
                        {(field) => (
                          <label className="grid gap-1.5 font-medium">
                            Email
                            <Input
                              required
                              type="email"
                              autoComplete="email"
                              maxLength={254}
                              name={field.name}
                              value={field.state.value}
                              onChange={(e) =>
                                field.handleChange(e.target.value)
                              }
                              onBlur={field.handleBlur}
                            />
                          </label>
                        )}
                      </form.Field>
                      <form.Field name="password">
                        {(field) => (
                          <div className="grid gap-1.5">
                            <label
                              htmlFor="new-password"
                              className="font-medium"
                            >
                              Password
                            </label>
                            <Input
                              id="new-password"
                              type="password"
                              autoComplete="new-password"
                              required
                              minLength={12}
                              maxLength={128}
                              aria-describedby="password-help"
                              name={field.name}
                              value={field.state.value}
                              onChange={(e) =>
                                field.handleChange(e.target.value)
                              }
                              onBlur={field.handleBlur}
                            />
                            <p
                              id="password-help"
                              className="text-muted-foreground text-xs"
                            >
                              Use at least 12 characters.
                            </p>
                          </div>
                        )}
                      </form.Field>
                    </>
                  )}
                  <form.Field name="role">
                    {(field) => (
                      <div className="grid gap-1.5">
                        <label htmlFor="account-role" className="font-medium">
                          Role
                        </label>
                        <Select
                          disabled={self || busy}
                          value={field.state.value}
                          onValueChange={(value) =>
                            field.handleChange(value as Role)
                          }
                        >
                          <SelectTrigger id="account-role" className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>{roleOptions()}</SelectContent>
                        </Select>
                        <p className="text-muted-foreground text-sm">
                          {self
                            ? 'Ask another admin to change your role.'
                            : permissions[field.state.value]}
                        </p>
                      </div>
                    )}
                  </form.Field>
                  {error && (
                    <p
                      role="alert"
                      className="text-destructive-foreground break-words"
                    >
                      {error}
                    </p>
                  )}
                  {!self && (
                    <div className="flex items-center justify-end gap-2 border-t pt-4">
                      <Button variant="outline" type="button" onClick={close}>
                        Cancel
                      </Button>
                      <form.Subscribe selector={(state) => state.values.role}>
                        {(role) => (
                          <Button
                            type="submit"
                            disabled={busy || role === account?.role}
                          >
                            {busy
                              ? 'Saving…'
                              : creating
                                ? 'Create account'
                                : 'Save changes'}
                          </Button>
                        )}
                      </form.Subscribe>
                    </div>
                  )}
                </fieldset>
              </form>
            )}
          </SheetContent>
        </Sheet>
      )}
    </form.Subscribe>
  )
}
