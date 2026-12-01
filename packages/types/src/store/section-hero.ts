/**
 * The opening's `standard` variant's own setting: its second button.
 * Today's stage drew only the first of its two buttons, so `hidden` (the
 * default, and what a section saved before the setting reads as) keeps
 * that look; `quiet` draws the second beside the first, quiet
 * (`.gf-btn--quiet`). Absent until the shop sets it, so a saved opening
 * prints as it did (adr/0066).
 *
 * The full image's `second_button` (`section-hero-full.ts`) is that
 * variant's own, with its own steps: a switch drops one and starts the other.
 *
 * Mirrors the backend's `sections/hero.ts`; a unit test keeps them equal.
 * Imports nothing at run time (the storefront takes it from the
 * `@qticaret/types/section-hero` subpath).
 */
export const HERO_SECOND_BUTTONS = ["hidden", "quiet"] as const
export type HeroSecondButton = (typeof HERO_SECOND_BUTTONS)[number]

/** Absent (an opening saved before it) or unknown (a newer backend's): today's look. */
export const HERO_SECOND_BUTTON_DEFAULT: HeroSecondButton = "hidden"

/** The step as the contract knows it, read forgivingly. */
export function heroSecondButtonOf(value: unknown): HeroSecondButton {
  return HERO_SECOND_BUTTONS.find((step) => step === value) ?? HERO_SECOND_BUTTON_DEFAULT
}
