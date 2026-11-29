import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import { requireUserActor } from "./actor"
import { refuseOffCollectionSeo } from "../validation/collection-reads"
import { seoPublishGate } from "../validation/seo-publish-gate"
import { rateLimit } from "./rate-limit"
import { StoreGetSeoPaths, StoreGetSeoResolve, StorePostNotFound } from "../store/seo/validators"
import { AdminPutSeoMeta } from "../admin/seo/[entity_type]/[entity_id]/validators"
import { AdminPutLocaleSlug } from "../admin/seo/[entity_type]/[entity_id]/slugs/validators"
import { AdminGetAssessments, AdminPostAssessmentFix } from "../admin/seo/assessments/validators"
import {
  AdminGetNotFound,
  AdminGetOldPaths,
  AdminGetRedirects,
  AdminGetSeoResolve,
  AdminGetUrlStyle,
  AdminPostRedirect,
  AdminPostRedirectImport,
  AdminPostReleasePath,
} from "../admin/seo/redirects/validators"

const get = (matcher: string, schema: Parameters<typeof validateAndTransformQuery>[0]) => ({
  matcher,
  methods: ["GET" as const],
  middlewares: [validateAndTransformQuery(schema, {})],
})

/**
 * SEO routes (F3.4, F3.5): a page's own fields (adr/0015), redirect rules,
 * old paths and the 404 log (adr/0017), and the storefront's resolve and
 * 404 report. Integration keys may write rules too: a migration (F14)
 * brings an old site's addresses.
 */
export const SEO_ROUTES = [
  {
    matcher: "/admin/seo/:entity_type/:entity_id",
    methods: ["PUT" as const],
    // Collections off: a collection's fields are refused as a missing route, before the body
    middlewares: [refuseOffCollectionSeo("meta"), validateAndTransformBody(AdminPutSeoMeta)],
  },
  // docs/24 §3 C3: a record's slug in another language; collections off, as their fields
  {
    matcher: "/admin/seo/:entity_type/:entity_id/slugs",
    methods: ["GET" as const],
    middlewares: [refuseOffCollectionSeo("meta")],
  },
  {
    matcher: "/admin/seo/:entity_type/:entity_id/slugs/:locale",
    methods: ["PUT" as const],
    middlewares: [refuseOffCollectionSeo("meta"), validateAndTransformBody(AdminPutLocaleSlug)],
  },
  {
    matcher: "/admin/seo/:entity_type/:entity_id/slugs/:locale",
    methods: ["DELETE" as const],
    middlewares: [refuseOffCollectionSeo("meta")],
  },
  get("/admin/seo/redirects", AdminGetRedirects),
  ...["/admin/seo/redirects", "/admin/seo/redirects/:id"].map((matcher) => ({
    matcher,
    methods: ["POST" as const],
    middlewares: [validateAndTransformBody(AdminPostRedirect)],
  })),
  // A thousand rows of a few hundred characters each, beyond Express's 100 kB
  {
    matcher: "/admin/seo/redirect-file",
    methods: ["POST" as const],
    bodyParser: { sizeLimit: "2mb" },
    middlewares: [validateAndTransformBody(AdminPostRedirectImport)],
  },
  get("/admin/seo/resolve", AdminGetSeoResolve),
  get("/admin/seo/old-paths", AdminGetOldPaths),
  // Releasing cannot be undone (the path may be taken at once): people only
  {
    matcher: "/admin/seo/old-paths/release",
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPostReleasePath)],
  },
  get("/admin/seo/not-found", AdminGetNotFound),
  get("/admin/seo/url-style", AdminGetUrlStyle),
  get("/admin/seo/assessments", AdminGetAssessments),
  // The audit's report file, as a job's result: fetched by people (adr/0014)
  {
    matcher: "/admin/seo/audit/report",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  // F3.13: taking a product live passes the advisor when the shop asks so
  {
    matcher: "/admin/products/:id",
    methods: ["POST" as const],
    middlewares: [seoPublishGate],
  },
  {
    matcher: "/admin/seo/assessments/:kind/:id/fix",
    methods: ["POST" as const],
    middlewares: [refuseOffCollectionSeo("fix"), validateAndTransformBody(AdminPostAssessmentFix)],
  },
  get("/store/seo/resolve", StoreGetSeoResolve),
  get("/store/seo/paths", StoreGetSeoPaths),
  {
    matcher: "/store/seo/not-found",
    methods: ["POST" as const],
    middlewares: [
      rateLimit(() => RATE_LIMIT_PROFILES.seo_report),
      validateAndTransformBody(StorePostNotFound),
    ],
  },
]
