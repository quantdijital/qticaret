import { useForm, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { CountedField } from "@qticaret/admin-ui/patterns/field-counter"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { SCENE_NAME_MAX, SCENE_TEXT_MAX, sceneLength } from "@/features/ai/api/scenes"
import type { OwnScene } from "@/features/ai/api/scenes"

const C = "ai.scenes"

interface Fields {
  name: string
  prompt: string
}

/**
 * One saved scene in the standard form dialog: its name and the
 * background it describes (counted to 200). A name left empty is the
 * description's first words. The server cleans both again.
 */
export function AiSceneDialog({
  scene,
  saving,
  onSave,
  onClose,
}: {
  /** The scene to change; null: a new one. */
  scene: OwnScene | null
  saving: boolean
  onSave: (fields: Fields) => Promise<boolean>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const form = useForm<Fields>({
    defaultValues: { name: scene?.name ?? "", prompt: scene?.prompt ?? "" },
  })
  const { errors, isDirty } = form.formState
  const prompt = useWatch({ control: form.control, name: "prompt" })

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      title={t(scene ? `${C}.editTitle` : `${C}.addTitle`)}
      description={t(`${C}.dialogDescription`)}
      size="sm"
      dirty={isDirty}
      saving={saving}
      onSubmit={() => {
        void form.handleSubmit(async (fields) => {
          if (await onSave({ name: fields.name.trim(), prompt: fields.prompt.trim() })) {
            onClose()
          }
        })()
      }}
    >
      <DialogBody>
        <div className="flex flex-col gap-2">
          <Label htmlFor="ai-scene-name">{t(`${C}.name`)}</Label>
          <Input
            id="ai-scene-name"
            maxLength={SCENE_NAME_MAX}
            placeholder={t(`${C}.namePlaceholder`)}
            {...form.register("name")}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="ai-scene-prompt">{t(`${C}.prompt`)}</Label>
          <CountedField count={sceneLength(prompt)} max={SCENE_TEXT_MAX}>
            <Textarea
              id="ai-scene-prompt"
              rows={3}
              maxLength={SCENE_TEXT_MAX}
              placeholder={t("ai.scene.custom.placeholder")}
              aria-invalid={errors.prompt ? true : undefined}
              aria-describedby="ai-scene-prompt-hint"
              {...form.register("prompt", { validate: (value) => value.trim() !== "" })}
            />
          </CountedField>
          <p
            id="ai-scene-prompt-hint"
            className={cn(
              "-mt-0.5 text-xs text-muted-foreground",
              errors.prompt && "text-destructive-text"
            )}
          >
            {errors.prompt
              ? t(`${C}.promptRequired`)
              : `${t("ai.scene.custom.hint")} ${t("ai.scene.custom.privacy")}`}
          </p>
        </div>
      </DialogBody>
    </FormDialog>
  )
}
