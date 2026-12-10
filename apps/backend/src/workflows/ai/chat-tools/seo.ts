import { z } from "@medusajs/framework/zod"
import { readSeoSummary } from "../../../api/admin/seo/assessments/summary/read"
import { datasetOf } from "../../../lib/ai/chat/datasets"
import { readOutput } from "../../../lib/ai/chat/tools/types"
import type { ChatTool, Text } from "../../../lib/ai/chat/tools/types"

/**
 * The SEO advisor's picture as a chat tool (adr/0093 Ek 2026-12-07): what
 * `GET /admin/seo/assessments/summary` gives (docs/14 §5): the average
 * product score, products per grade, those with a critical finding and
 * the products that need the most work. Scores and the shop's titles.
 */

const GRADES: Readonly<Record<string, Text>> = {
  excellent: { tr: "Mükemmel", en: "Excellent" },
  good: { tr: "İyi", en: "Good" },
  needs_work: { tr: "Geliştirilmeli", en: "Needs work" },
  poor: { tr: "Zayıf", en: "Poor" },
}

const NoInput = z.object({}).strict()

export const seoSummaryTool: ChatTool<z.infer<typeof NoInput>> = {
  id: "seo_summary",
  kind: "read",
  route: "/admin/seo/assessments/summary",
  description:
    "The SEO advisor's view of the products now: average score (0–100), how many products are excellent, good, need work or poor, how many have a critical finding, and the ten weakest products with their score. For open SEO setup steps use pending_tasks.",
  input: NoInput,
  run: async (context) => {
    const summary = await readSeoSummary(context.scope)
    const { locale } = context
    const grade = (code: unknown) => GRADES[String(code)]?.[locale] ?? code
    return readOutput(
      context,
      {
        as_of: "now",
        products_scored: summary.products,
        average_score: summary.average,
        with_critical_finding: summary.critical,
      },
      [
        datasetOf(
          locale,
          {
            name: "seo_grades",
            about: "Products per SEO grade.",
            columns: [
              {
                key: "grade",
                tr: "Not",
                en: "Grade",
                format: "text",
                from: (row) => grade(row["grade"]),
              },
              { key: "count", tr: "Ürün", en: "Products", format: "number" },
            ],
          },
          Object.entries(summary.grades).map(([code, count]) => ({ grade: code, count }))
        ),
        datasetOf(
          locale,
          {
            name: "weakest_seo_products",
            about: "The products with the lowest SEO score.",
            columns: [
              { key: "title", tr: "Ürün", en: "Product", format: "text" },
              { key: "score", tr: "Puan", en: "Score", format: "number" },
              {
                key: "grade",
                tr: "Not",
                en: "Grade",
                format: "text",
                from: (row) => grade(row["grade"]),
              },
            ],
          },
          summary.lowest
        ),
      ]
    )
  },
}
