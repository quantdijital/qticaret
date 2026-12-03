/**
 * A planned chat action's alerts (adr/0093 Ek "Planlı eylemler"), in the
 * shop's language for Medusa's own feed; the panel words them from their
 * data. `{{title}}` is the action's kind, `{{summary}}` the server's
 * summary of the records it touches.
 */
export const AI_ACTION_ALERTS = {
  tr: {
    "ai.action_ran": {
      title: "Planlı işlem uygulandı: {{title}}",
      description: "{{summary}} Sonuç, sohbetinizde yazılı.",
    },
    "ai.action_failed": {
      title: "Planlı işlem uygulanamadı: {{title}}",
      description:
        "Hiçbir şey değişmedi ya da yalnız bir kısmı değişti. Nedeni sohbetinizde yazılı.",
    },
    "ai.action_reverted": {
      title: "Planlı işlem eski haline döndü: {{title}}",
      description: "Planladığınız saatte değişiklik geri alındı.",
    },
    "ai.action_revert_failed": {
      title: "Eski haline dönüş yapılamadı: {{title}}",
      description:
        "Değişiklik yerinde kaldı. Nedeni sohbetinizde yazılı; ilgili ekrandan elle düzeltebilirsiniz.",
    },
    "ai.action_reminder": {
      title: "Yaklaşık bir saat sonra uygulanacak: {{title}}",
      description: "{{summary}} İstemiyorsanız Sohbet > Planlananlar'dan iptal edin.",
    },
  },
  en: {
    "ai.action_ran": {
      title: "Planned change made: {{title}}",
      description: "{{summary}} The outcome is in your chat.",
    },
    "ai.action_failed": {
      title: "Planned change not made: {{title}}",
      description: "Nothing, or only part of it, changed. The reason is in your chat.",
    },
    "ai.action_reverted": {
      title: "Planned change put back: {{title}}",
      description: "The change was taken back at the time you planned.",
    },
    "ai.action_revert_failed": {
      title: "Planned return not made: {{title}}",
      description: "The change stays. The reason is in your chat; fix it on its screen by hand.",
    },
    "ai.action_reminder": {
      title: "Runs in about an hour: {{title}}",
      description: "{{summary}} Cancel it in Chat > Planned if you no longer want it.",
    },
  },
} as const
