import { randomInt } from "node:crypto"
import { mailboxPasswordSchema } from "@qticaret/types/control-plane"

/**
 * A mailbox's password (docs/27 M7): the owner's own, held to the
 * contract's rule (`mailboxPasswordSchema`), or one made here at random,
 * answered once and never kept. 20 characters from 56 letters, digits and
 * signs (about 116 bits), the look-alikes (0/O, 1/l/I) left out so it can
 * be typed from the screen.
 */

const LOWER = "abcdefghijkmnopqrstuvwxyz"
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"
const DIGITS = "23456789"
const SIGNS = "-_.!"
const ALL = LOWER + UPPER + DIGITS + SIGNS
export const GENERATED_LENGTH = 20

const pick = (from: string): string => from.charAt(randomInt(from.length))

export function generatePassword(): string {
  // One of each kind, the rest from all, then shuffled (Fisher–Yates)
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SIGNS)]
  while (chars.length < GENERATED_LENGTH) {
    chars.push(pick(ALL))
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1)
    const a = chars[i]
    const b = chars[j]
    if (a !== undefined && b !== undefined) {
      chars[i] = b
      chars[j] = a
    }
  }
  return chars.join("")
}

export const passwordAcceptable = (password: string): boolean =>
  mailboxPasswordSchema.safeParse(password).success
