import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { NOTE_ERRORS } from "../../lib/ai/notes/limits"
import type { NoteSource } from "../../lib/ai/notes/limits"
import { AI_CHAT_MODULE } from "../../modules/ai-chat"
import type { ShopNoteRow } from "../../modules/ai-chat/notes-store"
import type AiChatModuleService from "../../modules/ai-chat/service"

/**
 * "Mağaza notları" written (adr/0093 Ek 2026-12-06): a note added,
 * changed or deleted by the owner or an admin (the routes' rule). The
 * store checks the text (one line, 300 characters, no personal data) and
 * the shop's limits (30 notes, 4,000 characters) under one lock. Each step
 * puts its row back if a later one fails; the audit entry is the admin
 * mutation's own (`api/http/audit`, `resources/ai-notes.ts`).
 */

const notesOf = (container: MedusaContainer) =>
  container.resolve<AiChatModuleService>(AI_CHAT_MODULE)

export interface AddShopNoteInput {
  text: string
  source: NoteSource
  user_id: string
}

const addShopNoteStep = createStep(
  "ai-shop-note-add",
  async (input: AddShopNoteInput, { container }) => {
    const note = await notesOf(container).addNote(input)
    return new StepResponse(note, note.id)
  },
  async (id, { container }) => {
    if (id !== undefined) {
      await notesOf(container).removeNote(id)
    }
  }
)

export const addShopNoteWorkflow = createWorkflow(
  "ai-shop-note-add",
  (input: AddShopNoteInput) => new WorkflowResponse(addShopNoteStep(input))
)

export interface UpdateShopNoteInput {
  id: string
  text: string
  user_id: string
}

const updateShopNoteStep = createStep(
  "ai-shop-note-update",
  async (input: UpdateShopNoteInput, { container }) => {
    const { before, after } = await notesOf(container).updateNote(input)
    return new StepResponse(after, before)
  },
  async (before: ShopNoteRow | undefined, { container }) => {
    if (before !== undefined) {
      await notesOf(container).restoreNote(before)
    }
  }
)

export const updateShopNoteWorkflow = createWorkflow(
  "ai-shop-note-update",
  (input: UpdateShopNoteInput) => new WorkflowResponse(updateShopNoteStep(input))
)

const removeShopNoteStep = createStep(
  "ai-shop-note-remove",
  async (input: { id: string }, { container }) => {
    const removed = await notesOf(container).removeNote(input.id)
    if (removed === null) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, NOTE_ERRORS.notFound)
    }
    return new StepResponse({ id: removed.id }, removed)
  },
  async (removed: ShopNoteRow | undefined, { container }) => {
    if (removed !== undefined) {
      await notesOf(container).restoreNote(removed)
    }
  }
)

export const removeShopNoteWorkflow = createWorkflow(
  "ai-shop-note-remove",
  (input: { id: string }) => new WorkflowResponse(removeShopNoteStep(input))
)
