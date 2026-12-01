import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import {
  SUPPORT_ATTACHMENTS_PER_MESSAGE,
  SUPPORT_ATTACHMENT_MAX_BYTES,
  SUPPORT_IMAGE_TYPES,
} from "@qticaret/types/control-plane"
import { useImageDrafts } from "@qticaret/admin-ui/hooks/use-image-drafts"
import { errorText } from "@/lib/errors"
import { uploadSupportImage } from "./api"

const S = "supportDesk"

/** What the file picker offers. */
export const SUPPORT_IMAGE_ACCEPT = SUPPORT_IMAGE_TYPES.join(",")

const RULES = {
  max: SUPPORT_ATTACHMENTS_PER_MESSAGE,
  maxBytes: SUPPORT_ATTACHMENT_MAX_BYTES,
  types: SUPPORT_IMAGE_TYPES,
}

/**
 * The images picked for the next support message (adr/0061 Ek "Destek
 * talepleri", 2026-12-01): each uploaded at once; one of another type,
 * past 5 MB or past five is left out with a word why.
 */
export function useSupportImages() {
  const { t } = useTranslation()
  return useImageDrafts({
    rules: RULES,
    upload: uploadSupportImage,
    onProblem: (problem, name) => {
      toast.error(t(`${S}.images.problems.${problem}`, { name, count: RULES.max }))
    },
    describeError: (error) => errorText(t, error),
  })
}
