/**
 * A shop's code on the platform (its slug), by the rules the control plane
 * holds too (`@qticaret/types/control-plane`, shop-code.ts): lower-case
 * letters, digits and single hyphens, 3 to 30, starting with a letter. The
 * control plane checks again: reserved names, taken codes, look-alikes.
 */
export {
  SHOP_CODE_PATTERN as SLUG_PATTERN,
  shopCodeFromName as slugFromName,
} from "@qticaret/types/control-plane"
