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
import { fromMap, page } from "./nav-item"
import type { NavItem } from "./nav-item"

/**
 * The pages under a menu item (navigation.ts), each with its icon: the
 * tabs and queues a section already has, one click from the menu. The
 * item's own list comes first, so the folded menu's card holds it too.
 */

/** Reports: each kind (reports-layout.tsx's tabs). */
export const REPORTS_CHILDREN: NavItem[] = [
  page("reports.summary", "/reports", "reports.tabs.summary", ChartPie),
  fromMap("reports.products", Package),
  fromMap("reports.categories", FolderTree),
  fromMap("reports.brands", Tag),
  page("reports.customers", "/reports/customers", "reports.tabs.customers", UsersRound),
  fromMap("reports.marketing", Megaphone),
  fromMap("reports.daily", CalendarDays),
  fromMap("reports.finance", Landmark),
  fromMap("reports.stock", Warehouse),
  fromMap("reports.search", Search),
]

/** Orders: the list, the payment links (adr/0051) and the queues waiting on someone (docs/06 §4). */
export const ORDERS_CHILDREN: NavItem[] = [
  page("orders.all", "/orders", "nav.sub.allOrders", List),
  fromMap("paymentLinks", Link2),
  fromMap("orders.review", ShieldAlert),
  fromMap("orders.chargebacks", Gavel),
  fromMap("orders.invoices", ReceiptText),
]

/** Customers: customers-nav.tsx's screens, with the same gates. */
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

/** Wholesale (ADR-0068): wholesale-nav.tsx's screens. */
export const WHOLESALE_CHILDREN: NavItem[] = [
  page("wholesale.all", "/wholesale", "nav.sub.allWholesalers", Store),
  fromMap("wholesale.tiers", Award),
  fromMap("wholesale.orders", ClipboardList),
]

/** Promotions: promotions-nav.tsx's screens; gift cards while the shop has them on. */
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
