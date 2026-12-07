import type { CategoryCardView } from "./card-views"
import type {
  AddressStepView,
  ContractView,
  ForeignAddressStepView,
  ForeignAddressValues,
  OptionView,
  OrderStepView,
  PlaceOrderResult,
} from "./checkout-views"
import type { ProductCardView } from "./product-views"
import type { AccountLegacyOrdersView } from "./legacy-order-views"
import type { FormAction } from "./theme"
import type { ImageView, LinkView, PaginationView } from "./views"

/**
 * The customer account's view models (D8). The sign-in forms answer like
 * the checkout's place-order form: an error, or a proof of work to solve
 * and send again (adr/0044).
 */
export type ChallengeResult = PlaceOrderResult

export type AuthMode = "login" | "register" | "forgot" | "reset" | "verify" | "lookup"

export interface AuthPageView {
  mode: AuthMode
  /** A message already in words (a link sent, a password changed…). */
  notice: string | null
  /** The address to fill in, when known (a reset link's, a pending verification's). */
  email: string | null
  /** reset: the link's key; verify: the code from the link. */
  token: string | null
  /** verify: the browser no longer holds the asking login, so the password is asked again. */
  needsPassword: boolean
  /** register: the membership text to accept, when the shop published one. */
  terms: ContractView | null
  /** Where to go after signing in (a path on the shop). */
  next: string | null
  /** register, login: a migration invite's key from the link (`?davet=`), sent along. */
  invite: string | null
  /**
   * lookup: the shop's carriers' own tracking pages (adr/0046 Ek
   * 2026-11-05), for a shopper who holds a tracking number; none: no list.
   */
  carriers?: LinkView[]
  /**
   * register: the shop's published KVKK notice (adr/0046 Ek 2026-11-05,
   * hesap), linked beside the form; none: no line.
   */
  privacyPath?: string | null
  /** The other forms' addresses (login, register, forgot). */
  links: Record<"login" | "register" | "forgot", string>
}

export type AuthAction = (state: ChallengeResult, form: FormData) => Promise<ChallengeResult>

export interface AuthActions {
  /** Fields: `email`, `password`, `next`, `challenge`, and `davet` with an invite. */
  login: AuthAction
  /** Fields: `first_name`, `last_name`, `email`, `phone`, `password`, `accept`, `challenge`. */
  register: AuthAction
  /** Field: `email`. */
  forgot: AuthAction
  /** Fields: `token`, `password`. */
  reset: AuthAction
  /** Fields: `code`, and `email`, `password` when the browser no longer holds the login. */
  verify: AuthAction
  /** "Find my order": `display_id`, `email`, `challenge`; the link goes by e-mail. */
  lookup: AuthAction
}

export type AccountSection = "overview" | "orders" | "profile" | "favorites" | "addresses"

export interface AccountOrderView {
  displayId: string
  placedAt: string
  status: string
  paymentStatus: string
  total: string
  itemCount: number
  path: string
  /** Up to three of its lines' photos, in order (adr/0046 Ek 2026-11-05, hesap); none: no pictures. */
  images?: ImageView[]
  /**
   * Where it stands, the order page's steps read from its statuses alone
   * (no parcel dates); null: cancelled; none: not known.
   */
  progress?: OrderStepView[] | null
}

export interface AccountPageView {
  section: AccountSection
  name: string
  email: string
  /** The sections' links; `section` names each (adr/0046 Ek 2026-11-05, hesap), so a theme may give it an icon. */
  nav: (LinkView & { current: boolean; section?: AccountSection })[]
  notice: string | null
  orders: AccountOrderView[]
  /** The orders' pages (orders section). */
  pagination: PaginationView | null
  /**
   * The orders from the shop's previous site, read only (orders section,
   * adr/0042 §4), drawn under the current ones; absent or null: none, no
   * section.
   */
  legacyOrders?: AccountLegacyOrdersView | null
  /**
   * The customer's saved addresses, in lines (addresses section).
   * `foreign`: a foreign address's values, for its edit form, on a page
   * abroad that offers `foreignAddress` (docs/24 §3 D1); absent elsewhere.
   */
  addresses: { id: string; name: string; lines: string[]; foreign?: ForeignAddressValues }[]
  /** The empty form for one more address, its province list filled (addresses section). */
  newAddress?: AddressStepView | null
  /**
   * The foreign address form in the Turkish one's stead (docs/24 §3 D1):
   * only on a page abroad while the shop sells there, its countries the
   * international region's. Absent or null: the Turkish form, as before.
   */
  foreignAddress?: ForeignAddressStepView | null
  /**
   * The customer's saved products (favorites section); `card`, the
   * product's live card (price, stock), when it is on sale here.
   */
  favorites: {
    id: string
    title: string
    path: string
    image: ImageView | null
    card?: ProductCardView | null
  }[]
  /**
   * The shop's top categories as picture tiles, for a list with nothing in
   * it yet (no orders, no favourites) to start from; none: no tiles.
   */
  categories?: CategoryCardView[]
  /** The customer's KVKK requests, in words (profile section). */
  privacyRequests: { kind: string; status: string; received: string; due: string }[]
  /** The invoice details (F8): who the invoice is for; the tax id shown masked. */
  billing: {
    type: "individual" | "corporate"
    legalName: string
    taxOffice: string
    taxIdMasked: string | null
  } | null
  profile: {
    first_name: string
    last_name: string
    phone: string
    marketingEmail: boolean
    marketingSms: boolean
    marketingVersion: string
  }
}

export interface AccountActions {
  /** A plain form: `id`, the address to drop. */
  removeAddress: (form: FormData) => Promise<void>
  /** The address form's fields but the e-mail: one more address in the book. */
  addAddress?: (
    state: { ok: boolean; error: string | null },
    form: FormData
  ) => Promise<{ ok: boolean; error: string | null }>
  /**
   * The foreign address form's fields but the e-mail (docs/24 §3 D1): one
   * more foreign address in the book, or with `id` that saved address
   * changed. Drawn when the view has `foreignAddress`.
   */
  saveForeignAddress?: FormAction
  /** A province's districts, and a district's neighbourhoods, for the address form. */
  districts?: (province: string) => Promise<OptionView[]>
  neighborhoods?: (district: string) => Promise<OptionView[]>
  /** A plain form: `kind` (export, erasure), the customer's KVKK request. */
  requestPrivacy: (form: FormData) => Promise<void>
  /** Fields: `type` (individual, corporate), `legal_name`, `tax_office`, `tax_id`. */
  saveBilling: FormAction
  /** A plain form: `id`, the favorite to drop. */
  removeFavorite: (form: FormData) => Promise<void>
  /** Fields: `first_name`, `last_name`, `phone`. */
  saveProfile: FormAction
  /** Fields: `marketing_email`, `marketing_sms`, `marketing_version`. */
  saveConsents: FormAction
  /** A plain form: signs out. */
  logout: (form: FormData) => Promise<void>
}
