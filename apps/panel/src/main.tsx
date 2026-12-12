import "@fontsource-variable/geist"
// The storefront's Inter, for the theme editor's sample looks (theme-sample-look.ts); loaded on use
import "@fontsource-variable/inter"
import "./styles/globals.css"
import "./styles/phone-motion.css"
import "./lib/i18n"
import { SectionOwner } from "@qticaret/admin-ui/hooks/use-section-open"
import { trackBrokenImages } from "@qticaret/admin-ui/lib/broken-images"
import { trackInputMode } from "@qticaret/admin-ui/lib/input-mode"
import { bootTheme } from "@qticaret/admin-ui/theme"
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider, createRouter } from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { CURRENT_USER_KEY } from "./features/auth/api/me"
import { refreshStandingAfter } from "./features/auth/api/staff"
import type { CurrentUser } from "./features/auth/api/me"
import { registerPanelWorker } from "./features/push/browser"
import { playIntro } from "./features/native/intro/intro"
import { markNativeApp } from "./features/native/platform"
import { followTopSurface } from "./features/native/system-bars"
import { startAppPush } from "./features/push/app-push-start"
import { captureInstallPrompt } from "./features/push/install-prompt"
import { stringifySearch } from "./lib/search-params"
import { routeTree } from "./routeTree.gen"
import { phoneTransition } from "./components/layout/phone-transitions"
import { startBackButton } from "./features/native/back-button"

// In the store app: its styles act like an app's (no selection on a long press)
markNativeApp()
// The store app's opening on a launch: "Q/" opens into the wordmark while the app boots
playIntro()
// Before the first paint: the remembered colours, or the defaults
bootTheme()
trackInputMode()
trackBrokenImages()
// The browser's install offer comes early; the dashboard's card shows it (adr/0094 §2)
captureInstallPrompt()
// In the store app: the status bar's icons follow the surface beneath them
followTopSurface()
// In the store app: the shop's Android channel before any push lands, and a left token dropped
startAppPush()
// In the store app: Android's back closes an open sheet first, then goes back (spec §6)
startBackButton()
// Staff push's service worker: push and notification taps only, no cache (public/sw.js)
if (import.meta.env.PROD) {
  void registerPanelWorker()
}

const queryClient: QueryClient = new QueryClient({
  // adr/0061 Ek C15: a refused write reads the role and the shop's status again
  mutationCache: new MutationCache({
    onError: (error) => {
      refreshStandingAfter(queryClient, error)
    },
  }),
  defaultOptions: { queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false } },
})

// Whose open and closed sections the browser remembers (docs/18 §7 CollapsibleSection)
const sectionOwner = () => queryClient.getQueryData<CurrentUser>(CURRENT_USER_KEY)?.id

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  scrollRestoration: true,
  // A phone: a deeper screen slides in, a shallower one back (spec §6); none elsewhere
  defaultViewTransition: { types: phoneTransition },
  // A filter's several choices read `?payment=paid,refunded` in the address
  stringifySearch,
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

const root = document.getElementById("root")
if (!root) {
  throw new Error("index.html has no #root element")
}
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <SectionOwner value={sectionOwner}>
        <RouterProvider router={router} />
      </SectionOwner>
    </QueryClientProvider>
  </StrictMode>
)
