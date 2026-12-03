import { mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { findAiService } from "../../lib/ai/registry/services"
import { STAFF_ROLES_MODULE } from "../../modules/staff-roles"
import type StaffRolesModuleService from "../../modules/staff-roles/service"
import { chatTurnWorkflow } from "../../workflows/ai/chat-turn"
import { AI_EVAL_QUESTIONS, evalAllowed, evalOutPath, evalReport } from "./report"
import type { EvalAnswer, EvalBlock } from "./report"

/**
 * `pnpm --filter backend ai:eval` (a local shop only: NODE_ENV development
 * or test): the chat's eight questions on one funding path, the report
 * written as markdown. The answers come from the shop's data and may name
 * customers: the report stays out of git and is read before it is shared.
 *
 * - `AI_EVAL_EMAIL`: who asks (the chat's role rules apply); left out, the first owner.
 * - `AI_EVAL_SERVICE`: `gemini`, `deepseek`, `qwen`... (the shop's own key,
 *   needs `ai.own_keys`, on in an unmanaged shop) or `platform` (the
 *   platform's credits: the shop linked to a control plane that holds a
 *   provider key and routes `text`; adr/0085 Ek 2026-12-03).
 * - `AI_EVAL_OUT`: the report's path (default `.ai-eval/ai-eval-<service>.md`, git-ignored).
 * - `AI_EVAL_PAUSE_MS`: a wait between questions (a free tier's rate limit).
 * - `AI_EVAL_ONLY`: some questions by number (`1,2,3`), for a run in parts.
 *
 * Each question opens its own conversation, so no answer leans on another.
 * Credits are spent on `platform` like any turn; the ledger counts them.
 */
export default async function runAiEval({ container }: ExecArgs): Promise<void> {
  if (!evalAllowed(process.env["NODE_ENV"])) {
    throw new Error("ai:eval runs on a local shop only (NODE_ENV development or test)")
  }
  const email = process.env["AI_EVAL_EMAIL"]
  const service = process.env["AI_EVAL_SERVICE"] ?? "platform"
  const out = evalOutPath(service, process.env["AI_EVAL_OUT"])
  const pause = Number(process.env["AI_EVAL_PAUSE_MS"] ?? "0")
  const users = await container
    .resolve(Modules.USER)
    .listUsers(email ? { email } : {}, { select: ["id"], take: 200 })
  const roles = await container
    .resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
    .rolesOf(users.map((each) => each.id))
  const user = email ? users[0] : users.find((each) => roles.get(each.id) === "owner")
  if (!user) {
    throw new Error("ai:eval: no such staff member (AI_EVAL_EMAIL), or no owner")
  }
  const only = (process.env["AI_EVAL_ONLY"] ?? "").split(",").filter(Boolean).map(Number)
  const asked = AI_EVAL_QUESTIONS.filter(
    (_, index) => only.length === 0 || only.includes(index + 1)
  )
  const startedAt = new Date().toISOString()
  const answers: EvalAnswer[] = []
  for (const [index, question] of asked.entries()) {
    if (index > 0 && pause > 0) {
      await sleep(pause)
    }
    const started = Date.now()
    try {
      const { result } = await chatTurnWorkflow(container).run({
        input: {
          user_id: user.id,
          conversation_id: null,
          message: question,
          locale: "tr",
          service,
          audit: {
            actor_type: "user",
            actor_id: user.id,
            request_id: null,
            ip: null,
            user_agent: "ai-eval",
          },
        },
      })
      answers.push({
        question,
        ms: Date.now() - started,
        error: result.error === null ? null : JSON.stringify(result.error),
        // Copied as plain records: the report reads them by shape (report.ts `blockLine`)
        blocks: (result.turn?.message.blocks ?? []).map((block): EvalBlock => ({ ...block })),
      })
    } catch (error) {
      answers.push({
        question,
        ms: Date.now() - started,
        error: error instanceof Error ? error.message : String(error),
        blocks: [],
      })
    }
  }
  const model =
    service === "platform" ? null : (findAiService(service)?.capabilities.text?.model ?? null)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, evalReport({ service, model, startedAt, answers }))
  container
    .resolve(ContainerRegistrationKeys.LOGGER)
    .info(`ai-eval: ${String(answers.length)} question(s) on ${service}, report in ${out}`)
}
