import { orderBoardQuery } from "@/features/orders/api/orders"

/**
 * A customer's orders by the order board's own stage rule, so the stages
 * on their page match the order list; a wholesaler's wholesale orders too
 * (ADR-0068 Ek 2026-11-15 (2)).
 */
export const customerOrdersQuery = (customerId: string) =>
  orderBoardQuery({ stage: "all", q: "", page: 0, customerId, segment: "all" })
