import {
  Award,
  BadgePercent,
  CalendarDays,
  ChartPie,
  ClipboardList,
  FolderTree,
  Gavel,
  Gift,
  Inbox,
  Landmark,
  Link2,
  List,
  Megaphone,
  MessageCircleQuestionMark,
  Package,
  ReceiptText,
  Search,
  Shapes,
  ShieldAlert,
  ShoppingCart,
  Star,
  Store,
  Tag,
  Tags,
  UserCheck,
  UserSearch,
  UsersRound,
  Warehouse,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { fromMap, page } from "./nav-item"
import type { NavItem } from "./nav-item"

/**
 * The pages under a menu item (navigation.ts), each with its icon: the
 * tabs and queues a section already has, one click from the menu. The
 * item's own list comes first, so the folded menu's card holds it too.
 */

// A report's link keeps the chosen period while moving between reports
const KEEP = { keepSearch: true } as const

function report(key: string, icon: LucideIcon): NavItem {
  return { ...fromMap(key, icon), ...KEEP }
}

/** Reports: each kind (reports-layout.tsx REPORT_TABS). */
export const REPORTS_CHILDREN: NavItem[] = [
  page("reports.summary", "/reports", "reports.tabs.summary", ChartPie, KEEP),
  report("reports.products", Package),
  report("reports.categories", FolderTree),
  report("reports.brands", Tag),
  page("reports.customers", "/reports/customers", "reports.tabs.customers", UsersRound, KEEP),
  report("reports.marketing", Megaphone),
  report("reports.daily", CalendarDays),
  report("reports.finance", Landmark),
  report("reports.stock", Warehouse),
  report("reports.search", Search),
]

/** Orders: the list, the payment links (adr/0051) and the queues waiting on someone (docs/06 §4). */
export const ORDERS_CHILDREN: NavItem[] = [
  page("orders.all", "/orders", "nav.sub.allOrders", List),
  fromMap("paymentLinks", Link2),
  fromMap("orders.review", ShieldAlert),
  fromMap("orders.chargebacks", Gavel),
  fromMap("orders.invoices", ReceiptText),
]

/** Customers: its screens, with the gates their pages have. */
export const CUSTOMERS_CHILDREN: NavItem[] = [
  page("customers.all", "/customers", "nav.sub.allCustomers", UsersRound),
  fromMap("customers.groups", Shapes),
  fromMap("customers.abandonedCarts", ShoppingCart),
  fromMap("customers.contactMessages", Inbox),
  fromMap("customers.travelers", UserCheck),
  // A marketplace buyer's own KVKK request (adr/0076 Ek D6): as the travelers' requests
  page(
    "customers.marketplaceBuyers",
    "/customers/marketplace-buyers",
    "customers.sectionMarketplaceBuyers",
    UserSearch,
    { needs: "travelerRequests" }
  ),
]

/** Wholesale (ADR-0068): its screens. */
export const WHOLESALE_CHILDREN: NavItem[] = [
  page("wholesale.all", "/wholesale", "nav.sub.allWholesalers", Store),
  fromMap("wholesale.tiers", Award),
  fromMap("wholesale.orders", ClipboardList),
]

/** Promotions: its screens; gift cards while the shop has them on. */
export const PROMOTIONS_CHILDREN: NavItem[] = [
  page("promotions.all", "/promotions", "nav.sub.allPromotions", BadgePercent),
  fromMap("promotions.priceLists", Tags),
  fromMap("promotions.giftCards", Gift),
]

/** Reviews and questions: the two queues customers' words wait in. */
export const REVIEWS_CHILDREN: NavItem[] = [
  page("reviews.all", "/reviews", "reviews.sectionReviews", Star),
  fromMap("reviews.questions", MessageCircleQuestionMark),
]
