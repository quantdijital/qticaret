import { textsFor } from "../editable/texts"
import type { EditSpec } from "../editable/types"
import { messageText } from "../texts"
import type { EmailBlock } from "./layout"
import { classicEmail } from "./parts"
import type { BodyPart, BodyParts } from "./parts"
import type { Brand } from "./types"

/**
 * The parts of an e-mail most templates share (docs/27 M3): the shop's
 * words (subject, preheader, heading, intro, as it reworded them) as the
 * `message` part, then the template's own parts, under its footer.
 */
export function editedBody<V>(
  spec: EditSpec<V>,
  names: readonly BodyPart[],
  footerKey: string,
  parts: (vars: V, brand: Brand) => Partial<Record<BodyPart, EmailBlock[]>>
): BodyParts<V> {
  return {
    names: ["message", ...names],
    build: (vars, brand, context) => {
      const text = textsFor(spec, vars, brand, context?.own)
      return {
        subject: text("subject"),
        preheader: text("preheader"),
        heading: text("heading"),
        parts: { message: [{ kind: "paragraph", text: text("intro") }], ...parts(vars, brand) },
        footer: messageText(footerKey, { shop: brand.shopName }),
      }
    },
  }
}

/** A template's `body` and the classic `email` drawn from it. */
export const withBody = <V>(body: BodyParts<V>) => ({ body, email: classicEmail(body) })
