import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useDocumentTitle } from "@qticaret/admin-ui/hooks/use-document-title"

const P = "privacyPage"

const EMAIL = "info@quantdijital.com"
const PHONE = "+90 534 307 13 50"
const PHONE_HREF = "tel:+905343071350"

/** Each section and its keys, in reading order: lists are bullets, the rest paragraphs. */
const SECTIONS: readonly {
  id: string
  paragraphs?: readonly string[]
  items?: readonly string[]
  ordered?: boolean
  after?: readonly string[]
}[] = [
  { id: "scope", paragraphs: ["p1", "p2"] },
  { id: "data", after: ["entry_text"] },
  { id: "notCollected", items: ["tracking", "camera", "biometric", "sdk"] },
  { id: "transfer", items: ["hosting", "push", "authorities"] },
  { id: "retention", items: ["account", "session", "push", "security"] },
  {
    id: "rights",
    paragraphs: ["intro"],
    items: ["a", "b", "c", "d", "e", "f", "g", "h"],
    ordered: true,
    after: ["apply"],
  },
  { id: "deletion", paragraphs: ["staff", "owner"] },
  { id: "changes", paragraphs: ["text"] },
]

const DATA_GROUPS = ["account", "push", "security"] as const

/**
 * `panel.<platform>/gizlilik`: the privacy notice the app stores link to
 * (adr/0094). Public and static: no session, no request, nothing but words;
 * served beside `/shop-entry` by the same nginx server.
 */
export function PrivacyPage() {
  const { t } = useTranslation()
  useDocumentTitle(t(`${P}.title`))

  const block = (id: string, key: string): ReactNode => t(`${P}.${id}.${key}`)

  return (
    <main className="min-h-svh bg-background px-4 py-10 text-foreground sm:py-16">
      <article className="mx-auto flex w-full max-w-2xl flex-col gap-8 text-sm leading-relaxed">
        <header className="flex flex-col gap-2">
          <h1 className="text-[22px] leading-tight font-semibold tracking-tight sm:text-2xl">
            {t(`${P}.title`)}
          </h1>
          <p className="text-muted-foreground">{t(`${P}.subtitle`)}</p>
          <p className="text-xs text-muted-foreground">{t(`${P}.updated`)}</p>
        </header>

        <section
          aria-labelledby="privacy-controller"
          className="flex flex-col gap-1 rounded-xl border border-border bg-card p-4 sm:p-5"
        >
          <h2 id="privacy-controller" className="text-base font-semibold">
            {t(`${P}.controller.title`)}
          </h2>
          <p className="font-medium">{t(`${P}.controller.name`)}</p>
          <p className="text-muted-foreground">{t(`${P}.controller.address`)}</p>
          <p>
            <span className="text-muted-foreground">{t(`${P}.controller.email_label`)}: </span>
            <a className="underline underline-offset-2" href={`mailto:${EMAIL}`}>
              {EMAIL}
            </a>
          </p>
          <p>
            <span className="text-muted-foreground">{t(`${P}.controller.phone_label`)}: </span>
            <a className="underline underline-offset-2" href={PHONE_HREF}>
              {PHONE}
            </a>
          </p>
        </section>

        {SECTIONS.map((section) => {
          const List = section.ordered ? "ol" : "ul"
          return (
            <section
              key={section.id}
              aria-labelledby={`privacy-${section.id}`}
              className="flex flex-col gap-3"
            >
              <h2 id={`privacy-${section.id}`} className="text-base font-semibold">
                {t(`${P}.${section.id}.title`)}
              </h2>
              {section.paragraphs?.map((key) => (
                <p key={key}>{block(section.id, key)}</p>
              ))}
              {section.id === "data" ? (
                <dl className="flex flex-col gap-3">
                  {DATA_GROUPS.map((group) => (
                    <div key={group} className="flex flex-col gap-0.5">
                      <dt className="font-medium">{t(`${P}.data.${group}_title`)}</dt>
                      <dd className="text-muted-foreground">{t(`${P}.data.${group}_text`)}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {section.items ? (
                <List
                  className={`flex flex-col gap-1.5 pl-5 ${section.ordered ? "list-[lower-alpha]" : "list-disc"}`}
                >
                  {section.items.map((key) => (
                    <li key={key}>{block(section.id, key)}</li>
                  ))}
                </List>
              ) : null}
              {section.after?.map((key) => (
                <p key={key}>{block(section.id, key)}</p>
              ))}
            </section>
          )
        })}

        <footer className="border-t border-border pt-6">
          <a className="text-muted-foreground underline underline-offset-2" href="/shop-entry">
            {t(`${P}.back`)}
          </a>
        </footer>
      </article>
    </main>
  )
}
