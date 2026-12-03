import { model } from "@medusajs/framework/utils"

/**
 * The low-credit warning's memory ("Kredi azalınca haber ver"): for each
 * period of the platform's credits (the day its grant renews), the level
 * last warned of (`ok`, `low`, `empty`) and how many times a level was
 * raised, which names each warning so one crossing tells once. A top-up
 * lowers the level again without telling; the next fall tells anew.
 */
export const AiCreditAlert = model
  .define("ai_credit_alert", {
    id: model.id({ prefix: "aicra" }).primaryKey(),
    /** `YYYY-MM-DD`: the day the period's grant renews. */
    period: model.text(),
    level: model.enum(["ok", "low", "empty"]).default("ok"),
    /**
     * The fewest credits seen left while warned: only a balance above it (a
     * top-up) lowers the level, never a threshold the owner moved.
     */
    credits_left: model.number().default(0),
    crossings: model.number().default(0),
  })
  .indexes([
    {
      name: "IDX_ai_credit_alert_period_unique",
      on: ["period"],
      unique: true,
      where: "deleted_at IS NULL",
    },
  ])
