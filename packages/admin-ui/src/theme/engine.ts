import type { Oklch } from "culori"
import { buttonForSavedLook } from "@qticaret/types"
import type {
  AppearanceSettings,
  ThemeButton,
  ThemeDensity,
  ThemeMode,
  ThemeRadius,
} from "@qticaret/types"
import { chartVars } from "./charts"
import {
  AA_LARGE,
  AA_TEXT,
  NEUTRAL,
  WHITE,
  contrast,
  css,
  cssAlpha,
  oklch,
  parseBrandColor,
  readableFill,
  standOut,
  textOn,
} from "./color"
import type { Brand, NeutralStep } from "./color"
import { groundOf, tone } from "./ground"
import type { Ground } from "./ground"
import { sidebarVars } from "./sidebar"

/**
 * The theme engine (docs/18 §5): from what the shop chose (brand colour,
 * surface tone, sidebar, radius, density, mode) to every token the panel paints with.
 * Pure: no DOM here (see `apply.ts`).
 */

export type ResolvedMode = Exclude<ThemeMode, "system">

export type ThemeVariables = Record<`--${string}`, string>

export interface ResolvedTheme {
  mode: ResolvedMode
  vars: ThemeVariables
  /** The brand colour was too light or too dark for readable text and was moved. */
  brandAdjusted: boolean
}

// Fixed status hues; only the lightness moves between modes
const STATUS = {
  success: { c: 0.15, h: 150 },
  warning: { c: 0.14, h: 60 },
  destructive: { c: 0.2, h: 25 },
  info: { c: 0.17, h: 255 },
} as const

// `soft`, the default, is 10 px since the 2026-12 look (8 px before)
const RADIUS_PX: Record<ThemeRadius, number> = { sharp: 4, soft: 10, round: 12 }
const DENSITY_PX: Record<ThemeDensity, { control: number; row: number }> = {
  comfortable: { control: 36, row: 44 },
  compact: { control: 32, row: 38 },
}

type Neutral = (step: NeutralStep) => string

function statusVars(mode: ResolvedMode, dark: Oklch): ThemeVariables {
  const vars: ThemeVariables = {}
  for (const [name, { c, h }] of Object.entries(STATUS)) {
    const base: Brand = { l: mode === "light" ? 0.55 : 0.68, c, h }
    const fill = readableFill(base, [0.4, 0.78], dark).color
    vars[`--${name}`] = css(fill)
    vars[`--${name}-foreground`] = css(textOn(fill, dark))
    // A quiet tint behind a status label, and the label's own darker (or,
    // in dark mode, lighter) step that reads on the tint and on cards
    const soft = oklch(mode === "light" ? 0.965 : 0.27, c * 0.35, h)
    vars[`--${name}-soft`] = css(soft)
    vars[`--${name}-text`] = css(
      standOut({ l: 0, c, h }, soft, AA_TEXT, mode === "light" ? 0.5 : 0.78)
    )
  }
  return vars
}

/**
 * The brand as text (links, "Göster"): the fill's own lightness, moved only
 * as far as AA on the surface it reads worst on (muted: the darkest light one,
 * the lightest dark one).
 */
function primaryText(brand: Brand, fill: Oklch, surface: Oklch): Oklch {
  return standOut(brand, surface, AA_TEXT, fill.l)
}

/**
 * The shop's colour as accents (2026-12 look): links (`--brand-text`, also
 * `--primary-text`), the open menu item's icon, a selected count's tint
 * (`--brand-soft`), the keyboard outline (`--ring`), the tiles' wash. The
 * main buttons (`--primary`) take it only when the shop chose "Marka";
 * otherwise they are the text's ink.
 */
function brandVars(
  brand: Brand,
  fill: Oklch,
  text: Oklch,
  dark: Oklch,
  soft: number
): ThemeVariables {
  const fillCss = css(fill)
  return {
    "--brand": fillCss,
    "--brand-foreground": css(textOn(fill, dark)),
    "--brand-text": css(text),
    "--brand-soft": cssAlpha(fill, soft),
    "--primary-text": css(text),
    "--ring": fillCss,
  }
}

/** The main buttons: ink (the text's colour) or the brand fill, with what reads on it. */
function primaryVars(button: ThemeButton, ink: Oklch, fill: Oklch, dark: Oklch): ThemeVariables {
  const primary = button === "brand" ? fill : ink
  return {
    "--primary": css(primary),
    "--primary-foreground": css(textOn(primary, dark)),
  }
}

function lightVars(
  brand: Brand,
  g: Ground,
  n: Neutral,
  dark: Oklch,
  button: ThemeButton
): ThemeVariables {
  const fill = readableFill(brand, [0.4, 0.62], dark).color
  const shade = (alpha: number) => cssAlpha(tone(g, 0.2, 0.01), alpha)
  return {
    "--background": n(75),
    "--foreground": n(950),
    "--card": css(WHITE),
    "--card-foreground": n(950),
    "--popover": css(WHITE),
    "--popover-foreground": n(950),
    ...primaryVars(button, tone(g, NEUTRAL[900]), fill, dark),
    ...brandVars(brand, fill, primaryText(brand, fill, tone(g, NEUTRAL[100])), dark, 0.09),
    "--secondary": n(100),
    "--secondary-foreground": n(900),
    "--muted": n(100),
    // A lighter grey than before (0.48), held at AA on the darkest light surface it is read
    // on: the accent, a chosen option's ground (a little darker than the muted grey)
    "--muted-foreground": css(
      standOut({ l: 0, c: g.c, h: g.h }, tone(g, 0.955, g.accent), AA_TEXT, 0.54)
    ),
    "--accent": css(tone(g, 0.955, g.accent)),
    "--accent-foreground": css(tone(g, 0.35, g.accentText)),
    "--border": n(200),
    // Fields are drawn in the border's tone, their shadow lifts them
    "--input": n(200),
    "--shadow-card": `0 1px 2px 0 ${shade(0.05)}`,
    "--shadow-raised": `0 1px 3px 0 ${shade(0.08)}, 0 1px 2px -1px ${shade(0.08)}`,
    "--shadow-button": `inset 0 1px 0 0 ${cssAlpha(WHITE, 0.12)}, 0 1px 2px 0 ${shade(0.18)}`,
    // A tile's ground: the card with a breath of the brand at its foot
    "--surface-wash": `color-mix(in oklch, ${css(fill)} 4.5%, ${css(WHITE)})`,
  }
}

function darkVars(
  brand: Brand,
  g: Ground,
  n: Neutral,
  dark: Oklch,
  button: ThemeButton
): ThemeVariables {
  // On a dark page the fill must also stand out from the page itself
  const fill = readableFill(brand, [0.58, 0.78], dark).color
  const surface = (l: number) => css(tone(g, l))
  const black = (alpha: number) => cssAlpha(oklch(0, 0, 0), alpha)
  return {
    "--background": surface(0.145),
    "--foreground": n(50),
    "--card": surface(0.19),
    "--card-foreground": n(50),
    "--popover": surface(0.21),
    "--popover-foreground": n(50),
    ...primaryVars(button, tone(g, NEUTRAL[50]), fill, dark),
    ...brandVars(brand, fill, primaryText(brand, fill, tone(g, 0.24)), dark, 0.16),
    "--secondary": surface(0.24),
    "--secondary-foreground": n(100),
    "--muted": surface(0.24),
    "--muted-foreground": n(400),
    "--accent": css(tone(g, 0.29, g.accent)),
    "--accent-foreground": css(tone(g, 0.86, g.accentText)),
    "--border": surface(0.27),
    "--input": surface(0.27),
    "--shadow-card": `0 1px 0 0 ${black(0.3)}`,
    "--shadow-raised": `0 1px 3px 0 ${black(0.4)}, 0 1px 2px -1px ${black(0.4)}`,
    "--shadow-button": `0 1px 2px 0 ${black(0.4)}`,
    // Plain in dark: a wash would only muddy the card
    "--surface-wash": surface(0.19),
  }
}

/** A look saved or remembered (this browser's copy) before the choice reads as the server reads it. */
const buttonOf = (button: ThemeButton | undefined, brandColor: string): ThemeButton =>
  button ?? buttonForSavedLook(brandColor)

/** Every token for one mode; `brandAdjusted` says whether the brand had to move for AA text. */
export function resolveTheme(settings: AppearanceSettings, mode: ResolvedMode): ResolvedTheme {
  const brand = parseBrandColor(settings.brand_color)
  const g = groundOf(settings.surface, brand, mode)
  const dark = tone(g, NEUTRAL[950])
  const n: Neutral = (step) => css(tone(g, NEUTRAL[step]))
  const button = buttonOf(settings.button, settings.brand_color)
  const colors =
    mode === "light" ? lightVars(brand, g, n, dark, button) : darkVars(brand, g, n, dark, button)
  const density = DENSITY_PX[settings.density]
  return {
    mode,
    brandAdjusted: readableFill(brand, [0.4, 0.62], dark).adjusted,
    vars: {
      ...colors,
      ...sidebarVars(settings.sidebar, brand, g, mode, dark),
      ...statusVars(mode, dark),
      ...chartVars(brand, g, mode),
      "--radius": `${String(RADIUS_PX[settings.radius])}px`,
      "--control-height": `${String(density.control)}px`,
      "--row-height": `${String(density.row)}px`,
    },
  }
}

export { AA_LARGE, AA_TEXT, contrast, parseBrandColor }
