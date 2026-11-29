import { randomUUID } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { DEFAULT_CIRCUIT_BREAKER } from "../../../lib/clients/circuit-breaker"
import { correctionFailure, withAiBreaker } from "../../../lib/ai/breaker"
import { textConnectorWith, textTargetOf } from "../../../lib/ai/connector-of"
import type { AiImageInput } from "../../../lib/ai/connectors/types"
import { aiProviderError } from "../../../lib/ai/errors"
import type { AiErrorKey } from "../../../lib/ai/errors"
import { readVisionSource, visionImage } from "../../../lib/ai/image-input"
import { failureOf } from "../../../lib/ai/outcome"
import type { AiCapability } from "../../../lib/ai/registry/capabilities"
import { findAiTask, runsAs } from "../../../lib/ai/registry/tasks"
import type { CardAllowed } from "../../../lib/ai/product-card"
import { isPickAllowed, isPickTask } from "../../../lib/ai/product-picks"
import type { PickAllowed } from "../../../lib/ai/product-picks"
import { isAttributeAllowed } from "../../../lib/ai/product-attributes"
import type { AttributeAllowed } from "../../../lib/ai/product-attributes"
import { isFaqAllowed } from "../../../lib/ai/product-faq"
import type { FaqAllowed } from "../../../lib/ai/product-faq"
import { isPostDraftAllowed } from "../../../lib/ai/post-draft"
import type { PostDraftAllowed } from "../../../lib/ai/post-draft"
import {
  runAttributesTask,
  runCardTask,
  runFaqTask,
  runPickTask,
  runPostDraftTask,
  runTranslationTask,
} from "../../../lib/ai/run-card"
import { isTranslationAllowed } from "../../../lib/ai/translation"
import type { TranslationAllowed } from "../../../lib/ai/translation"
import { runTextTask } from "../../../lib/ai/run-text"
import type { CampaignAllowed } from "../../../lib/ai/campaign-text"
import { isCampaignTask, runCampaignTask } from "../../../lib/ai/run-campaign"
import { PLATFORM_SERVICE_ID } from "../../../lib/ai/registry/platform-service"
import { chargeTally } from "../charge-tally"
import { transportFor } from "../transport-for"
import { correctionClaim, correctionUsageOf } from "./correction-claim"

export interface CallServiceInput {
  task: string
  capability: AiCapability
  service: string
  system: string
  data: string
  /** A vision task's picture: its stored file, read here (never an address, never its bytes in a step). */
  image_file_id?: string | null
  /** A product card's or a pick task's lists, read on the server (task-input); its answer may name nothing else. */
  allowed?:
    | CardAllowed
    | PickAllowed
    | AttributeAllowed
    | FaqAllowed
    | PostDraftAllowed
    | TranslationAllowed
    | null
  /** A bulk message's limits (its figures, an SMS's end), read on the server (task-input). */
  campaign?: CampaignAllowed | null
  /** The run's operation (select-service), its correction call carrying the same; none given, one is made here. */
  operation?: string | null
}

/** How the call ended; never the key, the service's own words or its raw answer. */
export interface CallOutcome {
  status: "succeeded" | "refused" | "failed" | "timeout" | "cancelled"
  model: string
  /** The gated suggestion; only when `succeeded`. The first candidate when there are several. */
  text: string | null
  /** Every gated candidate in order (adr/0074 §4); `[text]` for a one-text task, empty unless `succeeded`. */
  candidates: string[]
  /**
   * The correction call (adr/0074 §4), when the first answer had no
   * candidate through the gate: recorded as its own usage row. The fields
   * above then describe the first call's usage (it was refused) and the
   * suggestion as offered (the correction's, when it passed).
   */
  correction: CorrectionUsage | null
  /** The gate's problems; only when `refused`. */
  problems: string[]
  input_tokens: number | null
  output_tokens: number | null
  /** Pictures sent (vision) or given back (an image edit); null for a text task. */
  images: number | null
  duration_ms: number
  error_key: AiErrorKey | null
  error_code: string | null
  retry_after_ms: number | null
  /** On credits: what the gateway charged the (first) call; null or absent otherwise. */
  credits?: number | null | undefined
}

/** The correction call's usage row: how it ended and what it counted. */
export interface CorrectionUsage {
  status: CallOutcome["status"]
  input_tokens: number | null
  output_tokens: number | null
  images: number | null
  duration_ms: number
  error_code: string | null
  /** On credits: what the gateway charged the correction (0 within the operation's charge). */
  credits?: number | null | undefined
}

/**
 * A vision task's picture from the shop's own file storage, re-encoded
 * for the call (lib/ai/image-input.ts). Anything unreadable is
 * `ai.input_unsupported`, before the service is called.
 */
async function pictureOf(
  container: Pick<MedusaContainer, "resolve">,
  fileId: string | null,
  service: string
): Promise<AiImageInput> {
  if (fileId === null || fileId === "") {
    throw aiProviderError({ service, key: "ai.input_unsupported", code: "image_missing" })
  }
  let bytes: Buffer | null
  try {
    // Streamed and cut at the source limit: a large file is never read whole
    bytes = await readVisionSource(await container.resolve(Modules.FILE).getDownloadStream(fileId))
  } catch {
    throw aiProviderError({ service, key: "ai.input_unsupported", code: "image_unreadable" })
  }
  if (bytes === null) {
    throw aiProviderError({ service, key: "ai.input_unsupported", code: "image_size" })
  }
  return visionImage(bytes, service)
}

export const retryAfterOf = (error: unknown): number | null => {
  const value = (error as { retryAfterMs?: unknown } | null)?.retryAfterMs
  return typeof value === "number" ? value : null
}

/**
 * The call (adr/0071 §8.5, §8.6): the connector is built from the
 * registry inside this step with the key it reads, the call goes through
 * the service's circuit breaker, and its answer through the gate in the
 * same function (`runTextTask`), so no text reaches a suggestion without
 * passing it. A failure is returned, not thrown, so that its usage row is
 * written before the workflow fails and gives the quota back.
 *
 * No compensation: a text call leaves no remote job to cancel and no file
 * to delete, and a call made cannot be taken back (§8.5).
 */
export const callServiceStep = createStep(
  "ai-call-service",
  async (input: CallServiceInput, { container }) => {
    const started = Date.now()
    const task = findAiTask(input.task)
    const capability = input.capability === "vision" ? "vision" : "text"
    // The model recorded is the own service's; on credits none: the routed service never shows
    const own = textTargetOf(input.service, capability)
    const base = {
      model: own?.target.model ?? "",
      text: null,
      candidates: [],
      correction: null,
      problems: [],
      input_tokens: null,
      output_tokens: null,
      images: null,
      error_key: null,
      error_code: null,
      retry_after_ms: null,
    }
    // What each call on credits was charged, for its usage row
    const tally = chargeTally()
    try {
      const known = own !== null || input.service === PLATFORM_SERVICE_ID
      if (!task || !known || !runsAs(task, input.capability)) {
        throw aiProviderError({
          service: input.service,
          key: "ai.service_unavailable",
          code: "not_registered",
        })
      }
      const route = await transportFor(container, {
        service: input.service,
        capability,
        task: task.id,
        operation: input.operation ?? randomUUID(),
        onCharge: tally.onCharge,
      })
      const connector = textConnectorWith(route.service.id, capability, route.transport)
      const images =
        capability === "vision"
          ? [await pictureOf(container, input.image_file_id ?? null, input.service)]
          : undefined
      const prompt = { system: input.system, data: input.data }
      const withImages = images === undefined ? {} : { images }
      // A second call, when no candidate passed, takes a place under the day's ceiling only
      const claim = correctionClaim(container, input.capability)
      const allowed = input.allowed ?? null
      // A product card and a pick are read against their closed schemas and the shop's lists, never as free text
      const result = await withAiBreaker(
        { service: input.service, capability: input.capability },
        () =>
          task.gate === "translation"
            ? runTranslationTask({
                connector,
                task,
                prompt,
                // No segments read for this call: nothing passes (lib/ai/translation.ts)
                allowed: isTranslationAllowed(allowed)
                  ? allowed
                  : { kind: "translation", segments: {} },
              })
            : isCampaignTask(task)
              ? runCampaignTask({
                  connector,
                  task,
                  prompt,
                  // No limits read for this task: no figure is allowed, an SMS has no end counted
                  allowed: input.campaign ?? { kind: "campaign", numbers: [], sms: null },
                })
              : task.gate === "product_card"
                ? runCardTask({
                    connector,
                    task,
                    prompt,
                    allowed:
                      allowed &&
                      !isPickAllowed(allowed) &&
                      !isAttributeAllowed(allowed) &&
                      !isFaqAllowed(allowed) &&
                      !isPostDraftAllowed(allowed) &&
                      !isTranslationAllowed(allowed)
                        ? allowed
                        : { categories: [], attributes: [] },
                    ...withImages,
                  })
                : task.gate === "post_draft"
                  ? runPostDraftTask({
                      connector,
                      task,
                      prompt,
                      // No list read for this task: no link is offered, the gate still holds the text
                      allowed: isPostDraftAllowed(allowed)
                        ? allowed
                        : { kind: "post_draft", choices: [] },
                    })
                  : task.gate === "product_faq"
                    ? runFaqTask({
                        connector,
                        task,
                        prompt,
                        // No list read for this task: nothing is held against, the gate still is
                        allowed: isFaqAllowed(allowed)
                          ? allowed
                          : { kind: "product_faq", published: [] },
                      })
                    : task.gate === "product_attributes"
                      ? runAttributesTask({
                          connector,
                          task,
                          prompt,
                          // No list read for this task: nothing it names is allowed
                          allowed: isAttributeAllowed(allowed)
                            ? allowed
                            : { kind: "product_attributes", attributes: [] },
                          ...withImages,
                        })
                      : isPickTask(task)
                        ? runPickTask({
                            connector,
                            task,
                            prompt,
                            // No list read for this task: nothing it names is allowed
                            allowed:
                              isPickAllowed(allowed) && allowed.kind === task.gate
                                ? allowed
                                : { kind: task.gate, choices: [], taken: [] },
                          })
                        : runTextTask({
                            connector,
                            task,
                            prompt,
                            mayCorrect: claim.mayCorrect,
                            ...withImages,
                          }),
        DEFAULT_CIRCUIT_BREAKER,
        // The correction's own failure, returned inside the first call's permit, counts too
        correctionFailure
      )
      await claim.settle(result.correction)
      const correction = correctionUsageOf(result.correction, images?.length ?? null)
      const outcome: CallOutcome = {
        ...base,
        images: images?.length ?? null,
        status: result.status,
        text: result.status === "succeeded" ? result.text : null,
        candidates: result.status === "succeeded" ? result.candidates : [],
        correction: correction && { ...correction, credits: tally.at(1) },
        credits: tally.at(0),
        problems: result.status === "refused" ? result.problems : [],
        input_tokens: result.usage.inputTokens ?? null,
        output_tokens: result.usage.outputTokens ?? null,
        // The first call's own time; the correction's is on its row
        duration_ms: Date.now() - started - (correction?.duration_ms ?? 0),
      }
      return new StepResponse(outcome)
    } catch (error) {
      const failure = failureOf(error)
      const outcome: CallOutcome = {
        ...base,
        status: failure.status,
        duration_ms: Date.now() - started,
        error_key: failure.key,
        error_code: failure.code,
        retry_after_ms: retryAfterOf(error),
        credits: tally.at(0),
      }
      return new StepResponse(outcome)
    }
  }
)
