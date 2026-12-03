import { escapeXml } from "../../clients/xml"

/**
 * A small bar chart drawn as table cells (the summary e-mail's days): no
 * image and nothing loaded from elsewhere, so every mail client shows it
 * and none counts an open. Each bar is its share of the longest.
 */
export interface EmailBar {
  label: string
  value: string
  /** 0–1: the bar's length against the longest. */
  share: number
}

const FONT = "font-family:Arial,Helvetica,sans-serif;"
const MUTED = "#6b7280"

const percent = (share: number): number =>
  Number.isFinite(share) ? Math.max(0, Math.min(100, Math.round(share * 100))) : 0

function barCell(share: number, color: string): string {
  const filled = percent(share)
  // A zero bar is a thin line, so the day still reads as a day
  const fill =
    filled > 0
      ? `<td width="${String(filled)}%" style="background:${color};height:12px;font-size:0;line-height:0">&nbsp;</td>`
      : ""
  const rest =
    filled < 100
      ? `<td style="background:#f3f4f6;height:12px;font-size:0;line-height:0">&nbsp;</td>`
      : ""
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-radius:3px"><tr>${fill}${rest}</tr></table>`
}

export function barsHtml(rows: readonly EmailBar[], color: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px">${rows
    .map(
      (row) =>
        `<tr><td width="44" style="${FONT}font-size:13px;padding:3px 8px 3px 0;color:${MUTED};white-space:nowrap">${escapeXml(row.label)}</td><td style="padding:3px 0">${barCell(row.share, color)}</td><td width="96" style="${FONT}font-size:13px;padding:3px 0 3px 8px;text-align:right;color:#111827;white-space:nowrap">${escapeXml(row.value)}</td></tr>`
    )
    .join("")}</table>`
}

export const barsText = (rows: readonly EmailBar[]): string =>
  rows.map((row) => `${row.label}: ${row.value}`).join("\n")
