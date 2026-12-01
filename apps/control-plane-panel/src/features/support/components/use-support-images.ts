import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import {
  SUPPORT_ATTACHMENTS_PER_MESSAGE,
  SUPPORT_ATTACHMENT_MAX_BYTES,
  SUPPORT_IMAGE_TYPES,
} from "@qticaret/types/control-plane"
import { useImageDrafts } from "@qticaret/admin-ui/hooks/use-image-drafts"
import { uploadSupportImage } from "@/features/support/api"
import { errorText } from "@/lib/errors"

/** What the file picker offers. */
export const SUPPORT_IMAGE_ACCEPT = SUPPORT_IMAGE_TYPES.join(",")

const RULES = {
  max: SUPPORT_ATTACHMENTS_PER_MESSAGE,
  maxBytes: SUPPORT_ATTACHMENT_MAX_BYTES,
  types: SUPPORT_IMAGE_TYPES,
}

/**
 * The images picked for the member's next reply or note on a request
 * (adr/0061 Ek "Destek talepleri", 2026-12-01): each uploaded at once; one
 * of another type, past 5 MB or past five is left out with a word why.
 */
export function useSupportImages(requestId: string) {
  const { t } = useTranslation()
  return useImageDrafts({
    rules: RULES,
    upload: (file) => uploadSupportImage(requestId, file),
    onProblem: (problem, name) => {
      toast.error(t(`support.images.problems.${problem}`, { name, count: RULES.max }))
    },
    describeError: (error) => errorText(t, error),
  })
}
