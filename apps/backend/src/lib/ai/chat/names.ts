import type { Block, Row } from "./blocks"
import { ALIAS_IN_TEXT } from "./datasets"

/**
 * Customers' names in a reply (adr/0093 §4): a kept message never holds
 * one. Its blocks name a customer by the alias the model was shown, and
 * beside them the message keeps which customer each alias stands for
 * (`model_context.customers`, alias → customer id). The name is put in
 * when the message is answered to the person, from the customer as they
 * are then: a customer deleted since is "Silinmiş müşteri", and a person
 * whose role may not read the customers report is given the aliases.
 */

/** Alias → the customer's id. */
export type CustomerRefs = Readonly<Record<string, string>>

const DELETED = { tr: "Silinmiş müşteri", en: "Deleted customer" } as const

/** An alias is written in the turn's language: its first word says which. */
const deletedFor = (alias: string): string =>
  alias.startsWith("Customer") ? DELETED.en : DELETED.tr

/** The refs a kept message's `model_context` holds; none when it holds none. */
export function customerRefsOf(context: unknown): CustomerRefs {
  if (typeof context !== "object" || context === null) {
    return {}
  }
  const kept = (context as Record<string, unknown>)["customers"]
  if (typeof kept !== "object" || kept === null || Array.isArray(kept)) {
    return {}
  }
  return Object.fromEntries(
    Object.entries(kept).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""
    )
  )
}

/** Of the turn's aliases, those these blocks name: what a message keeps. */
export function refsIn(
  blocks: readonly Block[],
  aliases: ReadonlyMap<string, string>
): CustomerRefs {
  const text = JSON.stringify(blocks)
  return Object.fromEntries([...aliases].filter(([alias]) => text.includes(alias)))
}

/**
 * The blocks with each alias turned into its customer's name. `names` is
 * by customer id: a customer not in it is deleted, one without a name
 * (null) keeps the alias.
 */
export function withCustomerNames(
  blocks: readonly Block[],
  refs: CustomerRefs,
  names: ReadonlyMap<string, string | null>
): Block[] {
  if (Object.keys(refs).length === 0) {
    return [...blocks]
  }
  const nameOf = (alias: string): string => {
    const id = Object.hasOwn(refs, alias) ? refs[alias] : undefined
    if (id === undefined) {
      return alias
    }
    return names.has(id) ? (names.get(id) ?? alias) : deletedFor(alias)
  }
  const inText = (text: string) => text.replace(ALIAS_IN_TEXT, nameOf)
  const inRows = (rows: readonly Row[]): Row[] =>
    rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, cell]) => [
          key,
          typeof cell === "string" && Object.hasOwn(refs, cell) ? nameOf(cell) : cell,
        ])
      )
    )
  return blocks.map((block): Block => {
    if (block.type === "text") {
      return { ...block, text: inText(block.text) }
    }
    if (block.type === "table" || block.type === "chart") {
      return { ...block, title: inText(block.title), rows: inRows(block.rows) }
    }
    return block
  })
}
