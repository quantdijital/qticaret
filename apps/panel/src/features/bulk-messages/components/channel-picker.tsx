import { Mail, Smartphone } from "lucide-react"
import { useTranslation } from "react-i18next"
import { RadioGroup, RadioGroupItem } from "@qticaret/admin-ui/ui/radio-group"
import { BULK_CHANNELS } from "@/features/bulk-messages/api/types"
import type { BulkChannel } from "@/features/bulk-messages/api/types"

const ICONS = { email: Mail, sms: Smartphone } as const

/** E-posta or SMS: each campaign goes on one channel (adr/0050 §1). */
export function ChannelPicker({
  value,
  onChange,
  labelledBy,
  disabled = false,
}: {
  value: BulkChannel
  onChange: (channel: BulkChannel) => void
  labelledBy: string
  disabled?: boolean
}) {
  const { t } = useTranslation()
  return (
    <RadioGroup
      value={value}
      disabled={disabled}
      aria-labelledby={labelledBy}
      onValueChange={(next) => {
        onChange(next as BulkChannel)
      }}
      className="grid grid-cols-2 gap-2"
    >
      {/* A narrow column drops the icon so the label never truncates */}
      {BULK_CHANNELS.map((channel) => {
        const Icon = ICONS[channel]
        return (
          <label
            key={channel}
            className="@container flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-sm whitespace-nowrap has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent"
          >
            <RadioGroupItem value={channel} className="shrink-0" />
            <Icon
              className="hidden size-4 shrink-0 text-muted-foreground @min-[6.5rem]:block"
              aria-hidden="true"
            />
            <span className="min-w-0 truncate">{t(`bulkMessages.channels.${channel}`)}</span>
          </label>
        )
      })}
    </RadioGroup>
  )
}
