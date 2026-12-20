import { useEffect, useRef } from 'react'
import { useBlocker } from '@tanstack/react-router'

// Explicit sign-out destroys the session before the router redirects.
// Give the current editor the same chance to stop it as a normal navigation.
const beforeSignOut = 'openlims-before-signout'
export function canSignOut() {
  return window.dispatchEvent(new Event(beforeSignOut, { cancelable: true }))
}
export function useNavigationGuard(
  pending: () => boolean,
  discardMessage?: () => string | undefined,
) {
  function block() {
    const message = discardMessage?.()
    return pending() || (!!message && !window.confirm(message))
  }
  useEffect(() => {
    function check(event: Event) {
      if (block()) event.preventDefault()
    }
    window.addEventListener(beforeSignOut, check)
    return () => window.removeEventListener(beforeSignOut, check)
  })
  useBlocker({
    shouldBlockFn: block,
    enableBeforeUnload: () => pending() || !!discardMessage?.(),
  })
}

// Release synchronously before the caller navigates to the saved record.
export function usePendingWrite() {
  const writing = useRef(false)
  useNavigationGuard(() => writing.current)
  return async function save<T>(action: () => Promise<T>): Promise<T> {
    writing.current = true
    try {
      return await action()
    } finally {
      writing.current = false
    }
  }
}
