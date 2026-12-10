import { useSyncExternalStore } from "react"
import { vi } from "vitest"

/**
 * What the chat page's spec files mock, shared: the SDK's `fetch` and the
 * router's address. Each spec file mocks the modules with these
 * (`vi.mock(…, async () => …(await import("./chat-page.mocks")))`); this
 * file imports nothing of the page, so a mock's factory never waits on it.
 */

export const sdkFetch = vi.fn()

/** The open conversation in the address, and who listens to it. */
export const route = {
  id: null as string | null,
  listeners: new Set<() => void>(),
}

const subscribe = (listener: () => void) => {
  route.listeners.add(listener)
  return () => {
    route.listeners.delete(listener)
  }
}

/** `@tanstack/react-router` as the page uses it: the address is `route.id`. */
export const routerMock = () => ({
  useNavigate: () => (to: { params?: { conversationId?: string } }) => {
    route.id = to.params?.conversationId ?? null
    route.listeners.forEach((listener) => {
      listener()
    })
    return Promise.resolve()
  },
  useParams: () => {
    const id = useSyncExternalStore(subscribe, () => route.id)
    return id === null ? {} : { conversationId: id }
  },
})
