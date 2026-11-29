import type { HttpClient } from "./http"
import { settle } from "./http"

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

const CONTRACTS = [
  {
    kind: "distance_sales",
    tr: { title: "Mesafeli satış sözleşmesi", text: "Alıcı {alıcı_adı}." },
    en: { title: "Distance Sales Agreement", text: "Buyer {alıcı_adı}." },
  },
  {
    kind: "pre_information",
    tr: { title: "Ön bilgilendirme formu", text: "Adres: {teslimat_adresi}." },
    en: { title: "Preliminary Information Form", text: "Address: {teslimat_adresi}." },
  },
] as const

export type OrderContractKind = (typeof CONTRACTS)[number]["kind"]

const contractOf = (kind: OrderContractKind) =>
  CONTRACTS.find((contract) => contract.kind === kind) ?? CONTRACTS[0]

const poster =
  (http: HttpClient, headers: Record<string, string>) =>
  async (url: string, body: unknown = {}) => {
    const answer = await settle(http.post(url, body, { headers }))
    if (answer.status !== 200) {
      throw new Error(`${url} answered ${String(answer.status)}: ${JSON.stringify(answer.data)}`)
    }
  }

/** A new Turkish version of an order contract published (`note` makes its text differ). */
export async function publishTurkishContract(
  http: HttpClient,
  headers: Record<string, string>,
  kind: OrderContractKind,
  note = ""
): Promise<void> {
  const post = poster(http, headers)
  const { tr } = contractOf(kind)
  await post(`/admin/legal-documents/${kind}/draft`, {
    title: tr.title,
    body: doc(`${tr.text}${note}`),
  })
  await post(`/admin/legal-documents/${kind}/publish`)
}

/** The English text of the Turkish version in force saved, approved (no status: approved). */
export async function approveEnglishContract(
  http: HttpClient,
  headers: Record<string, string>,
  kind: OrderContractKind
): Promise<void> {
  const { en } = contractOf(kind)
  await poster(http, headers)(`/admin/legal-documents/${kind}/translations/en`, {
    title: en.title,
    body: doc(en.text),
  })
}

/**
 * The order contracts published in Turkish and approved in English
 * (docs/24 E1), as the "Yurt dışı satış" gate asks before sales go on
 * (D1 "Ön koşul"). Note: with the Turkish texts published, a checkout
 * needs the contracts accepted before its payment (adr/0041 §2).
 */
export async function approveEnglishContracts(
  http: HttpClient,
  headers: Record<string, string>
): Promise<void> {
  for (const { kind } of CONTRACTS) {
    await publishTurkishContract(http, headers, kind)
    await approveEnglishContract(http, headers, kind)
  }
}
