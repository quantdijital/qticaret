import type { MedusaContainer } from "@medusajs/framework/types"
import type { PersonFacts } from "../../lib/seo/jsonld"
import { storefrontPathIn } from "../../lib/seo/locales"
import { CATALOG_ENTITY_TYPES } from "../catalog/entity-paths"
import { openPathIn } from "./locale-gate"
import { rowOf } from "./payload-sources"

type PostAuthor = string | PersonFacts | null

/**
 * A blog post's author in another language (adr/0060, docs/24 C8): as the
 * Turkish one is built (`personOf`), their page linked, but only while the
 * index gate holds the author's page open in the language, at its address
 * there. Their photo and own pages carry no words and stay; their title
 * and bio are the Turkish record's and are left out. With the page closed,
 * their name alone: never a link to a 404 nor to the Turkish page.
 */
export async function postAuthorIn(
  container: Pick<MedusaContainer, "resolve">,
  postId: string,
  author: PostAuthor | undefined,
  locale: string
): Promise<PostAuthor> {
  if (!author || typeof author === "string") {
    return author ?? null
  }
  const entry = await rowOf<{ author_id?: string | null }>(
    container as MedusaContainer,
    "content_entry",
    ["id", "author_id"],
    postId
  )
  const path = entry?.author_id
    ? await openPathIn(
        container,
        { entity_type: CATALOG_ENTITY_TYPES.post_author, entity_id: entry.author_id },
        locale
      )
    : null
  if (!path) {
    return author.name
  }
  return {
    name: author.name,
    url: storefrontPathIn(locale, path),
    image: author.image ?? null,
    ...(author.sameAs ? { sameAs: author.sameAs } : {}),
  }
}
