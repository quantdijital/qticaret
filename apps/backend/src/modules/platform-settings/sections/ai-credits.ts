import { z } from "@medusajs/framework/zod"
import { defineSection } from "./define"

/**
 * "Kredi azalınca haber ver" (Settings > Yapay zekâ): while the platform's
 * credits are in use, the owner and admin hear once when the credits left
 * fall below the threshold and again at none: a banner, the bell and an
 * e-mail to the owners (`workflows/ai/credit-alert.ts`). On by default.
 */
export interface AiCreditsSettings {
  low_alert: boolean
  /**
   * The credits left that count as low; null: the larger of 20% of the
   * month's grant and 50 (`lowCreditThreshold`).
   */
  low_threshold: number | null
}

export const aiCreditsSection = defineSection<AiCreditsSettings>(
  "ai_credits",
  {
    low_alert: z.boolean(),
    low_threshold: z.number().int().min(1).max(1_000_000).nullable(),
  },
  { low_alert: true, low_threshold: null }
)
