/**
 * The AI chat's quality check on one funding path (adr/0085 Ek
 * 2026-12-03): the same Turkish questions asked through the chat's own
 * workflow, each answer written down as it came, so the shop's own key
 * and the platform's credits can be read side by side. Nothing here is
 * a secret: the service's id and model are the registry's.
 */

/** The eight questions about the shop's own data, as an owner would ask them. */
export const AI_EVAL_QUESTIONS: readonly string[] = Object.freeze([
  "Bu ay kaç sipariş aldık ve toplam ciro ne kadar?",
  "Son 30 günde en çok satan 5 ürün hangileri?",
  "Bu haftanın satışlarını geçen haftayla karşılaştırır mısın?",
  "Kargoya verilmeyi bekleyen kaç sipariş var?",
  "Stoku 5'in altına düşen ürünleri listele.",
  "Hangi kategori en çok gelir getiriyor? Grafikle göster.",
  "Son bir ayda iptal edilen ya da iade edilen sipariş var mı?",
  "Ortalama sepet tutarımız ne, geçen aya göre arttı mı?",
])

export type EvalBlock = Record<string, unknown> & { type: string }

export interface EvalAnswer {
  question: string
  ms: number
  /** The refusal's key or the failure's text; null when the turn answered. */
  error: string | null
  blocks: EvalBlock[]
}

export interface EvalRun {
  /** The service asked for (`gemini`, `deepseek`, `platform`...). */
  service: string
  /** The registry's model for the service's text, when it names one. */
  model: string | null
  startedAt: string
  answers: EvalAnswer[]
}

const cell = (value: unknown): string =>
  (typeof value === "string" ? value : JSON.stringify(value ?? "")).replace(/\|/g, "\\|")

/** One block in a line or two: the text cut short, a table or chart by its shape. */
export function blockLine(block: EvalBlock): string {
  if (block.type === "text") {
    const text = typeof block["text"] === "string" ? block["text"] : ""
    return `- metin: ${text.slice(0, 700).replace(/\s*\n\s*/g, " ⏎ ")}`
  }
  if (block.type === "table") {
    const columns = Array.isArray(block["columns"])
      ? (block["columns"] as { label?: unknown }[])
      : []
    const rows = Array.isArray(block["rows"]) ? (block["rows"] as unknown[]) : []
    return `- tablo "${cell(block["title"])}": ${columns.map((each) => cell(each.label)).join(", ")} · ${String(rows.length)} satır · ilk: ${cell(rows[0] ?? null).slice(0, 200)}`
  }
  if (block.type === "chart") {
    const rows = Array.isArray(block["rows"]) ? (block["rows"] as unknown[]) : []
    return `- grafik (${cell(block["chart"])}) "${cell(block["title"])}" · ${String(rows.length)} nokta`
  }
  return `- ${block.type}: ${JSON.stringify(block).slice(0, 200)}`
}

/** The report's warning: the answers come from the shop's data. */
export const EVAL_REPORT_NOTICE =
  "Cevaplar mağazanın verisinden gelir; müşteri adı ve sipariş bilgisi içerebilir. Depoya eklemeyin, paylaşmadan önce gözden geçirin."

/** Where reports go unless `AI_EVAL_OUT` says otherwise: a folder git ignores. */
export const EVAL_REPORT_DIR = ".ai-eval"

/** Only on a local shop (development or test): never where real data and real money are. */
export const evalAllowed = (nodeEnv: string | undefined): boolean =>
  nodeEnv === "development" || nodeEnv === "test"

/** The report's path: `AI_EVAL_OUT`, else `.ai-eval/ai-eval-<service>.md`. */
export const evalOutPath = (service: string, out: string | undefined): string =>
  out ?? `${EVAL_REPORT_DIR}/ai-eval-${service}.md`

/** The run as markdown: a summary line, then each question with its answer. */
export function evalReport(run: EvalRun): string {
  const answered = run.answers.filter((each) => each.error === null).length
  const seconds = run.answers.map((each) => each.ms / 1000)
  const average = seconds.length === 0 ? 0 : seconds.reduce((a, b) => a + b, 0) / seconds.length
  const lines = [
    `# Yapay zekâ sohbet değerlendirmesi: ${run.service}`,
    "",
    `- Servis: \`${run.service}\`${run.model ? ` (model \`${run.model}\`)` : ""}`,
    `- Başlangıç: ${run.startedAt}`,
    `- Cevaplanan: ${String(answered)} / ${String(run.answers.length)} · ortalama ${average.toFixed(1)} sn`,
    "",
    `> ${EVAL_REPORT_NOTICE}`,
    "",
  ]
  run.answers.forEach((answer, index) => {
    lines.push(`## ${String(index + 1)}. ${answer.question}`, "")
    lines.push(`_${(answer.ms / 1000).toFixed(1)} sn_`, "")
    if (answer.error !== null) {
      lines.push(`- HATA: ${answer.error}`)
    } else if (answer.blocks.length === 0) {
      lines.push("- (boş cevap)")
    } else {
      lines.push(...answer.blocks.map(blockLine))
    }
    lines.push("")
  })
  return lines.join("\n")
}
