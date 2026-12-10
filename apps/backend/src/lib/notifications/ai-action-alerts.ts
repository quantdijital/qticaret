/**
 * A planned chat action's alerts (adr/0093 Ek "Planlı eylemler"), in the
 * shop's language for Medusa's own feed; the panel words them from their
 * data. `{{title}}` is the action's kind, `{{summary}}` the server's
 * summary of the records it touches, written at proposal time: a reminder
 * leads with it (still ahead); an event that happened gives it after, as
 * its own "Plan: …" sentence (browser walk 2026-12-04).
 */
export const AI_ACTION_ALERTS = {
  tr: {
    "ai.action_ran": {
      title: "Planlı işlem uygulandı: {{title}}",
      description: "Sonuç sohbetinizde yazılı. Plan: {{summary}}",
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
        "Değişiklik (ya da bir kısmı) yerinde kaldı. Nedeni sohbetinizde yazılı; ilgili ekrandan elle düzeltebilirsiniz.",
    },
    "ai.action_reminder": {
      title: "Yaklaşık bir saat sonra uygulanacak: {{title}}",
      description: "{{summary}} İstemiyorsanız Sohbet > Planlananlar'dan iptal edin.",
    },
    "ai.action_cancelled": {
      title: "Planınız iptal edildi: {{title}}",
      description: "Bir yönetici planlı işleminizi iptal etti; hiçbir şey değişmedi.",
    },
    "ai.action_revert_cancelled": {
      title: "Dönüş planınız iptal edildi: {{title}}",
      description: "Bir yönetici eski haline dönüş planını iptal etti; değişiklik yerinde kalır.",
    },
    "ai.action_interrupted": {
      title: "Planlı işlem yarıda kaldı: {{title}}",
      description:
        "Sunucu çalışma sırasında durdu. Yazılan kısım varsa Geri al ile ya da planlanan dönüşte geri alınır.",
    },
    "ai.action_team_cancelled": {
      title: "Plan iptal edildi (onaylayan ekipten çıktı): {{title}}",
      description: "Hiçbir şey değişmedi. Plan: {{summary}}",
    },
    "ai.action_team_reverted": {
      title: "Sahipsiz plan eski haline döndü: {{title}}",
      description: "Onaylayan ekipten çıktığı için sonucu size bildiriliyor.",
    },
    "ai.action_team_revert_failed": {
      title: "Eski haline dönüş yapılamadı: {{title}}",
      description:
        "Değişiklik (ya da bir kısmı) yerinde kaldı; ilgili ekrandan elle düzeltin. Plan: {{summary}}",
    },
    "ai.action_team_interrupted": {
      title: "Planlı işlem yarıda kaldı: {{title}}",
      description:
        "Yazılan kısım planlanan dönüşte ya da Geri al ile geri alınabilir. Plan: {{summary}}",
    },
  },
  en: {
    "ai.action_ran": {
      title: "Planned change made: {{title}}",
      description: "The outcome is in your chat. Plan: {{summary}}",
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
      description:
        "The change (or a part of it) stays. The reason is in your chat; fix it on its screen by hand.",
    },
    "ai.action_reminder": {
      title: "Runs in about an hour: {{title}}",
      description: "{{summary}} Cancel it in Chat > Planned if you no longer want it.",
    },
    "ai.action_cancelled": {
      title: "Your plan was cancelled: {{title}}",
      description: "A manager cancelled your planned change; nothing changed.",
    },
    "ai.action_revert_cancelled": {
      title: "Your planned return was cancelled: {{title}}",
      description: "A manager cancelled the planned return; the change stays.",
    },
    "ai.action_interrupted": {
      title: "Planned change cut short: {{title}}",
      description:
        "The server stopped while it ran. What was written can be taken back with Undo or at the planned return.",
    },
    "ai.action_team_cancelled": {
      title: "Plan cancelled (its approver left): {{title}}",
      description: "Nothing changed. Plan: {{summary}}",
    },
    "ai.action_team_reverted": {
      title: "A plan without its approver was put back: {{title}}",
      description: "Its approver left the team, so you are told the outcome.",
    },
    "ai.action_team_revert_failed": {
      title: "Planned return not made: {{title}}",
      description:
        "The change (or part of it) stays; fix it on its screen by hand. Plan: {{summary}}",
    },
    "ai.action_team_interrupted": {
      title: "Planned change cut short: {{title}}",
      description:
        "What was written can be taken back at the planned return or with Undo. Plan: {{summary}}",
    },
  },
} as const
