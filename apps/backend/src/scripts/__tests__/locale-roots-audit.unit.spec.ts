import { localeRootFindings } from "../locale-roots-audit"

const entry = (id: string, path: string) => ({
  id,
  locale: "tr",
  path,
  status: "active",
  entity_type: "product",
  entity_id: `prod_${id}`,
})

const rule = (id: string, source: string, target: string | null, match = "exact") => ({
  id,
  source,
  match,
  target,
  status: target === null ? 410 : 301,
})

describe('localeRootFindings (docs/24 §3 "0")', () => {
  it("lists registry paths under a language root, never a word that only starts like one", () => {
    const found = localeRootFindings(
      [entry("1", "/en"), entry("2", "/en-eu/x"), entry("3", "/enerji"), entry("4", "/urun/en")],
      []
    )
    expect(found.map(({ id, kind }) => [id, kind])).toEqual([
      ["1", "url_entry"],
      ["2", "url_entry"],
    ])
  })

  it("lists a rule's source and its target under a language root, and openings any path matches", () => {
    const found = localeRootFindings(
      [],
      [
        rule("a", "/en/old", "/urun/x"),
        rule("b", "/eski", "/en/urun/x?ref=1"),
        rule("c", "/:lang/urun/:slug", "/urun/:slug", "pattern"),
        rule("d", "/eski/:slug", "/urun/:slug", "pattern"),
        rule("e", "/enerji", null),
      ]
    )
    expect(found.map(({ id, kind }) => [id, kind])).toEqual([
      ["a", "redirect_source"],
      ["b", "redirect_target"],
      ["c", "redirect_pattern"],
    ])
  })
})
