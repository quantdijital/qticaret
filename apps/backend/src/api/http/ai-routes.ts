import type { AuthenticatedMedusaRequest, MedusaRequest } from "@medusajs/framework/http"
import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import { findAiTask } from "../../lib/ai/registry/tasks"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import {
  AdminGetAiSuggestions,
  AdminGetAiUsage,
  AdminGetAiUsageReport,
  AdminPostAiCreditOrder,
  AdminPostAiAccept,
  AdminPostAiFaq,
  AdminPostAiGuidancePreview,
  AdminPostAiSuggestion,
} from "../admin/ai/validators"
import { AdminPostSeoFill } from "../admin/ai/seo-fill/validators"
import { AdminPostAssistantTurn } from "../admin/ai/assistant/validators"
import {
  AdminGetChatConversations,
  AdminPatchChatConversation,
  AdminPostChatTurn,
} from "../admin/ai/chat/validators"
import { AdminGetChatActionRows, AdminPostChatAction } from "../admin/ai/chat/actions/validators"
import { AdminPostShopNote, AdminUpdateShopNote } from "../admin/ai/notes/validators"
import { AI_ASSISTANT, AI_PLATFORM_CREDITS } from "../../modules/platform-settings/features"
import { requireUserActor } from "./actor"
import { rateLimit } from "./rate-limit"
import { requireFeature } from "./require-feature"

/**
 * adr/0071 §9, §11: the AI core's routes are for signed-in staff only (an
 * API key reaches none), each ask within a budget per staff member and
 * per address; who may do what is `permission-rules.ts`, and the task's
 * own roles are checked again in the workflow.
 */
/**
 * The budget an ask spends, by its task's capability (adr/0071 §8): work on
 * an image or a video is dearer and slower than text, so it counts against
 * the narrower `ai_media`. The body is read before validation, so an
 * unknown or missing task counts as text (validation then refuses it).
 */
export function aiSuggestionProfile(req: MedusaRequest) {
  const body: unknown = req.body
  const id =
    typeof body === "object" && body !== null ? (body as { task?: unknown }).task : undefined
  const task = typeof id === "string" ? findAiTask(id) : null
  // A `photo` task may send the product's picture: counted as one that does
  return task === null || (task.capability === "text" && task.photo !== true)
    ? RATE_LIMIT_PROFILES.ai_text
    : RATE_LIMIT_PROFILES.ai_media
}

/** A chat turn's guards, plain or streamed (adr/0093): one list, so the two cannot drift. */
const CHAT_TURN_MIDDLEWARES = [
  requireFeature(AI_ASSISTANT),
  requireUserActor,
  rateLimit(() => RATE_LIMIT_PROFILES.ai_assistant, {
    identity: (req) => (req as AuthenticatedMedusaRequest).auth_context.actor_id,
  }),
  validateAndTransformBody(AdminPostChatTurn),
]

export const AI_ROUTES = [
  {
    matcher: "/admin/ai/services",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  // The platform's credits (adr/0085 §3): the card's wallet, and a top-up request asked
  // within a narrow budget, its body the pack's id alone; no such route while the flag is off
  {
    matcher: "/admin/ai/credits",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  {
    matcher: "/admin/ai/credits/orders",
    methods: ["POST" as const],
    middlewares: [
      requireFeature(AI_PLATFORM_CREDITS),
      requireUserActor,
      rateLimit(() => RATE_LIMIT_PROFILES.ai_credit_order, {
        identity: (req) => (req as AuthenticatedMedusaRequest).auth_context.actor_id,
      }),
      validateAndTransformBody(AdminPostAiCreditOrder),
    ],
  },
  {
    matcher: "/admin/ai/usage",
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(AdminGetAiUsage, {})],
  },
  // "Yapay zekâ kullanımı": a period's sums, added up in the database (admin_default's limit)
  {
    matcher: "/admin/ai/usage/report",
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(AdminGetAiUsageReport, {})],
  },
  {
    matcher: "/admin/ai/suggestions",
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(AdminGetAiSuggestions, {})],
  },
  {
    matcher: "/admin/ai/suggestions",
    methods: ["POST" as const],
    middlewares: [
      requireUserActor,
      rateLimit(aiSuggestionProfile, {
        identity: (req) => (req as AuthenticatedMedusaRequest).auth_context.actor_id,
      }),
      validateAndTransformBody(AdminPostAiSuggestion),
    ],
  },
  {
    matcher: "/admin/ai/suggestions/:id/accept",
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPostAiAccept)],
  },
  // A product's FAQ draft taken: the kept items, gated again, added as the shop's questions
  {
    matcher: "/admin/ai/suggestions/:id/faq",
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPostAiFaq)],
  },
  {
    matcher: "/admin/ai/suggestions/:id/dismiss",
    methods: ["POST" as const],
    middlewares: [requireUserActor],
  },
  // "Dene" on the guidance page (adr/0074 §2): two text calls, a correction each at
  // most, so a budget of its own, narrower than an ask's (#247 D1)
  {
    matcher: "/admin/ai/guidance/preview",
    methods: ["POST" as const],
    middlewares: [
      requireUserActor,
      rateLimit(() => RATE_LIMIT_PROFILES.ai_preview, {
        identity: (req) => (req as AuthenticatedMedusaRequest).auth_context.actor_id,
      }),
      validateAndTransformBody(AdminPostAiGuidancePreview),
    ],
  },
  // The text tasks' default crafts and fixed rules (adr/0074 §3): code's text only
  {
    matcher: "/admin/ai/guidance/crafts",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  // The acceptance rate by task (adr/0074 §4): counts only
  {
    matcher: "/admin/ai/acceptance",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  // The bulk SEO fill (adr/0074 §5 madde 7): its count and review list read, the job queued
  // within a text ask's budget (the job itself is one at a time)
  {
    matcher: "/admin/ai/seo-fill",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  {
    matcher: "/admin/ai/seo-fill",
    methods: ["POST" as const],
    middlewares: [
      requireUserActor,
      rateLimit(() => RATE_LIMIT_PROFILES.ai_text, {
        identity: (req) => (req as AuthenticatedMedusaRequest).auth_context.actor_id,
      }),
      validateAndTransformBody(AdminPostSeoFill),
    ],
  },
  {
    matcher: "/admin/ai/seo-fill/suggestions",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  // The panel assistant (adr/0079 §8): no such routes while the shop's flag is off; a
  // turn within ten a minute a staff member, its body the conversation's id and a message
  {
    matcher: "/admin/ai/assistant/turns",
    methods: ["POST" as const],
    middlewares: [
      requireFeature(AI_ASSISTANT),
      requireUserActor,
      rateLimit(() => RATE_LIMIT_PROFILES.ai_assistant, {
        identity: (req) => (req as AuthenticatedMedusaRequest).auth_context.actor_id,
      }),
      validateAndTransformBody(AdminPostAssistantTurn),
    ],
  },
  {
    matcher: "/admin/ai/assistant/conversations/:id",
    methods: ["GET" as const, "DELETE" as const],
    middlewares: [requireFeature(AI_ASSISTANT), requireUserActor],
  },
  // The chat page (adr/0093): the assistant's flag, people only, a turn within the
  // assistant's budget; one's own conversations listed, read, renamed and deleted. The
  // turn with its live steps (Ek 2026-12-03) has the plain turn's guards, the same list
  ...["/admin/ai/chat/turns", "/admin/ai/chat/turns/stream"].map((matcher) => ({
    matcher,
    methods: ["POST" as const],
    middlewares: CHAT_TURN_MIDDLEWARES,
  })),
  // Where one's own turn stands, polled while a repeated one runs (Ek 2026-12-03)
  {
    matcher: "/admin/ai/chat/turns/:turn_id",
    methods: ["GET" as const],
    middlewares: [requireFeature(AI_ASSISTANT), requireUserActor],
  },
  {
    matcher: "/admin/ai/chat/conversations",
    methods: ["GET" as const],
    middlewares: [
      requireFeature(AI_ASSISTANT),
      requireUserActor,
      validateAndTransformQuery(AdminGetChatConversations, {}),
    ],
  },
  {
    matcher: "/admin/ai/chat/conversations/:id",
    methods: ["GET" as const, "DELETE" as const],
    middlewares: [requireFeature(AI_ASSISTANT), requireUserActor],
  },
  {
    matcher: "/admin/ai/chat/conversations/:id",
    methods: ["PATCH" as const],
    middlewares: [
      requireFeature(AI_ASSISTANT),
      requireUserActor,
      validateAndTransformBody(AdminPatchChatConversation),
    ],
  },
  // The chat's approved actions (adr/0093 Ek 2026-12-04): one's own card read (and its
  // rows); a click within its own budget, its body empty: what runs is the stored payload
  ...[
    "/admin/ai/chat/actions/:id",
    "/admin/ai/chat/actions/:id/rows",
    // adr/0093 Ek "Planlı eylemler": the planned list (one's own; a manager's, the shop's)
    "/admin/ai/chat/scheduled",
  ].map((matcher) => ({
    matcher,
    methods: ["GET" as const],
    middlewares: [
      requireFeature(AI_ASSISTANT),
      requireUserActor,
      ...(matcher.endsWith("/rows") ? [validateAndTransformQuery(AdminGetChatActionRows, {})] : []),
    ],
  })),
  ...["confirm", "cancel", "undo", "run-now", "cancel-revert"].map((click) => ({
    matcher: `/admin/ai/chat/actions/:id/${click}`,
    methods: ["POST" as const],
    middlewares: [
      requireFeature(AI_ASSISTANT),
      requireUserActor,
      rateLimit(() => RATE_LIMIT_PROFILES.ai_action, {
        identity: (req) => (req as AuthenticatedMedusaRequest).auth_context.actor_id,
      }),
      validateAndTransformBody(AdminPostChatAction),
    ],
  })),
  // "Mağaza notları" (adr/0093 Ek 2026-12-06): people only; every role reads, the owner and
  // admins write (`permission-rules.ts`), each write within its own budget
  {
    matcher: "/admin/ai/notes",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  ...[
    { matcher: "/admin/ai/notes", method: "POST" as const, body: AdminPostShopNote },
    { matcher: "/admin/ai/notes/:id", method: "POST" as const, body: AdminUpdateShopNote },
    { matcher: "/admin/ai/notes/:id", method: "DELETE" as const, body: null },
  ].map(({ matcher, method, body }) => ({
    matcher,
    methods: [method],
    middlewares: [
      requireUserActor,
      rateLimit(() => RATE_LIMIT_PROFILES.ai_note, {
        identity: (req) => (req as AuthenticatedMedusaRequest).auth_context.actor_id,
      }),
      ...(body === null ? [] : [validateAndTransformBody(body)]),
    ],
  })),
]
