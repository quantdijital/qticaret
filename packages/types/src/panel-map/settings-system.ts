import type { PanelMapEntry } from "./types"

/** Settings › Sistem: the package, security and team, connections, AI, flags and logs. */
export const SETTINGS_SYSTEM_ENTRIES = [
  {
    key: "settings.subscription",
    parent: "settings",
    path: "/settings/subscription",
    needs: "settings",
    label: "settings.sections.subscription",
    keywords: {
      tr: ["paket", "abonelik", "plan", "limit", "ödeme planı", "fatura geçmişi"],
      en: ["plan", "subscription", "package", "limits", "billing"],
    },
    help: {
      tr: "Mağazanın paketi, kullanım sınırları ve abonelik ödemesi.",
      en: "The shop's plan, usage limits and subscription payment.",
    },
  },
  {
    key: "settings.support",
    parent: "settings",
    path: "/settings/support",
    needs: "support",
    label: "settings.sections.support",
    keywords: {
      tr: ["destek", "destek talebi", "yardım", "platforma yaz", "sorun bildir"],
      en: ["support", "support request", "help", "ticket", "report a problem"],
    },
    help: {
      tr: "Platform ekibine talep açar, yanıtlarını okur ve yazışmayı sürdürürsünüz.",
      en: "Open a request to the platform team, read their replies and answer them.",
    },
  },
  {
    key: "settings.security",
    parent: "settings",
    path: "/settings/security",
    label: "settings.sections.security",
    keywords: {
      tr: ["şifre", "parola", "iki adımlı doğrulama", "güvenlik", "ekip", "kullanıcı"],
      en: ["password", "two-factor", "security", "team", "users"],
    },
    help: {
      tr: "Kendi hesabınız ve şifreniz, ekip üyeleri ve sahtekârlık önleme kuralları.",
      en: "Your own account and password, the team and the fraud rules.",
    },
  },
  {
    key: "settings.security.account",
    parent: "settings.security",
    path: "/settings/security",
    search: { part: "account" },
    label: "settings.security.tabs.account",
    keywords: {
      tr: ["şifre değiştir", "parola değiştir", "profil", "iki adımlı doğrulama", "oturumlar"],
      en: ["change password", "profile", "two-factor", "2fa", "sessions"],
    },
    help: {
      tr: "Adınız, e-postanız, şifreniz ve iki adımlı doğrulamanız.",
      en: "Your name, e-mail, password and two-step verification.",
    },
  },
  {
    key: "settings.security.team",
    parent: "settings.security",
    path: "/settings/security",
    search: { part: "team" },
    label: "settings.security.tabs.team",
    keywords: {
      tr: ["kullanıcı ekle", "personel", "çalışan", "rol", "yetki", "davet et"],
      en: ["add user", "staff", "employee", "role", "permissions", "invite"],
    },
    help: {
      tr: "Ekip üyelerini davet eder, rollerini ve yetkilerini belirlersiniz.",
      en: "Invite team members and set their roles and permissions.",
    },
  },
  {
    key: "settings.security.fraud",
    parent: "settings.security",
    path: "/settings/security",
    search: { part: "fraud" },
    label: "settings.security.tabs.fraud",
    keywords: {
      tr: ["dolandırıcılık", "şüpheli sipariş kuralı", "engelli müşteri", "kara liste"],
      en: ["fraud rules", "block list", "blocked customer"],
    },
    help: {
      tr: "Hangi siparişin incelemeye alınacağı ve mağazanın geri çevirdiği kişiler.",
      en: "Which orders are held for review and who the shop turns away.",
    },
  },
  {
    key: "settings.api",
    parent: "settings",
    path: "/settings/api",
    needs: "keys",
    label: "settings.sections.api",
    keywords: {
      tr: ["api anahtarı", "token", "geliştirici", "webhook"],
      en: ["api key", "token", "developer", "webhook"],
    },
    help: {
      tr: "Dış yazılımların mağazaya bağlanması için API anahtarları.",
      en: "API keys for outside software to connect to the shop.",
    },
  },
  {
    key: "settings.migration",
    parent: "settings",
    path: "/settings/migration",
    needs: "migration",
    label: "settings.sections.migration",
    keywords: {
      tr: ["taşı", "içe aktar", "shopify", "ikas", "ticimax", "eski site"],
      en: ["import", "migrate", "shopify", "old site"],
    },
    help: {
      tr: "Mağazayı eski platformundan ürünleri, müşterileri ve adresleriyle taşırsınız.",
      en: "Move the shop in from its old platform with its products, customers and addresses.",
    },
  },
  {
    key: "settings.audit",
    parent: "settings",
    path: "/settings/audit",
    needs: "audit",
    label: "settings.sections.audit",
    keywords: {
      tr: ["kim değiştirdi", "işlem geçmişi", "kayıt", "log"],
      en: ["who changed", "activity log", "history", "log"],
    },
    help: {
      tr: "Panelde kimin neyi ne zaman değiştirdiği ve arka planda çalışan işler.",
      en: "Who changed what and when in the panel, and the jobs running in the background.",
    },
  },
  {
    key: "settings.audit.jobs",
    parent: "settings.audit",
    path: "/settings/audit",
    search: { part: "jobs" },
    label: "settings.jobs.title",
    keywords: {
      tr: ["arka plan işi", "içe aktarma durumu", "dışa aktarma", "toplu işlem"],
      en: ["background job", "import status", "export", "bulk job"],
    },
    help: {
      tr: "İçe ve dışa aktarma gibi uzun süren işlerin durumu.",
      en: "The state of long jobs such as imports and exports.",
    },
  },
] satisfies readonly PanelMapEntry[]
