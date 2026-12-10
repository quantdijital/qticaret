"use strict"
// Deneme sürücüsü (docs/runbooks/docker-kurulum-akisi.md): üst panel imajının derlenmiş betiklerinin yanına bağlanır.
// medusa exec ./src/scripts/surucu.js <op> [slug]
const S = "/app/apps/control-plane/.medusa/server/src"
const { startRun } = require(`${S}/lib/provisioning/runs`)
const { plansIn, tenantsIn, provisioningIn } = require(`${S}/workflows/modules`)
const { createPackageWorkflow } = require(`${S}/workflows/plans/packages`)
const { moveTenantStatusWorkflow } = require(`${S}/workflows/tenants/tenant-status`)
const { reissuePlanDocuments } = require(`${S}/lib/fleet/reissue`)
const out = (l) => process.stdout.write(`${l}\n`)

async function tenantBySlug(container, slug) {
  const [t] = await tenantsIn(container).listTenants(
    { slug: [slug] },
    { select: ["id", "status", "shop_no"] }
  )
  if (!t) throw new Error(`no tenant ${slug}`)
  return t
}

async function run(container, slug, kind) {
  const t = await tenantBySlug(container, slug)
  const t0 = Date.now()
  const { done } = await startRun(container, { tenant_id: t.id, kind, requested_by: null })
  const r = await done
  out(`RUN ${kind} ${r.status} ${r.error_code ?? ""} ${((Date.now() - t0) / 1000).toFixed(1)}s`)
  for (const s of r.steps ?? []) {
    const ms =
      s.finished_at && s.started_at ? new Date(s.finished_at) - new Date(s.started_at) : null
    out(
      `  ${s.name.padEnd(16)} ${String(s.status).padEnd(10)} ${ms === null ? "" : (ms / 1000).toFixed(1) + "s"} ${s.error_code ?? ""} ${s.warning ?? ""} ${JSON.stringify(s.output ?? {})}`
    )
  }
  return r
}

module.exports.default = async function drive({ container, args }) {
  const [op, slug] = args
  if (op === "package") {
    const plans = plansIn(container)
    if ((await plans.packages()).some((p) => p.code === "baslangic")) return out("package exists")
    await createPackageWorkflow(container).run({
      input: {
        code: "baslangic",
        name: "Başlangıç",
        price: 49000,
        period: "monthly",
        trial_days: 14,
        grace_days: 7,
        limits: {
          products: 500,
          orders_per_month: 1000,
          staff: 2,
          storage_mb: 2048,
          llm_credits_per_month: 200,
          custom_domains: 1,
          email_marketing_monthly: 5000,
          mailboxes_included: 3,
        },
      },
    })
    return out("package made")
  }
  if (op === "record") {
    // The shop's record, its owner and company, without a run (tenant-create's steps, then a run below)
    const { createTenantWorkflow } = require(`${S}/workflows/tenants/create-tenant`)
    const { saveContactWorkflow } = require(`${S}/workflows/tenants/tenant-contacts`)
    const { storefrontHostname } = require(`${S}/lib/tenants/hostname`)
    const { shopDomainsOf } = require(`${S}/lib/tenants/domain-env`)
    const { parseEnv } = require(`${S}/lib/env`)
    const pkg = (await plansIn(container).packages()).find((p) => p.code === "baslangic")
    const { result } = await createTenantWorkflow(container).run({
      input: {
        slug,
        name: "Kahve Durağı",
        hostname: storefrontHostname(slug, shopDomainsOf(parseEnv())),
        created_by: null,
        package_id: pkg.id,
        sector_pack: null,
      },
    })
    await saveContactWorkflow(container).run({
      input: {
        tenant_id: result.id,
        contact_id: null,
        fields: {
          name: "Emre Şahin",
          role: "owner",
          email: "emre@kahveduragi.com.tr",
          phone: null,
        },
      },
    })
    out(`record ${result.id} ${result.slug} shop_no=${result.shop_no}`)
  }
  if (op === "record" || op === "company") {
    const t = await tenantBySlug(container, slug)
    await tenantsIn(container).saveCompany(t.id, {
      kind: "sole_proprietor",
      legal_name: "Emre Şahin",
      tax_office: "Çankaya",
      address_line: "Kızılay Mah. Ziya Gökalp Cad. No: 18/3",
      district: "Çankaya",
      city: "Ankara",
      postal_code: "06420",
    })
    return out("company saved")
  }
  if (op === "target") {
    const [, , version, commit] = args
    const { addReleaseWorkflow, setTargetReleaseWorkflow } = require(
      `${S}/workflows/fleet/releases`
    )
    const { result: rel } = await addReleaseWorkflow(container).run({
      input: { version, commit, notes: null, created_by: "system" },
    })
    const t = await tenantBySlug(container, slug)
    await setTargetReleaseWorkflow(container).run({
      input: { tenant_id: t.id, release_id: rel.id, actor: "system", reason: "deneme" },
    })
    return out(`target ${version} ${commit.slice(0, 12)}`)
  }
  if (op === "show") {
    const t = await tenantBySlug(container, slug)
    return out(`tenant ${t.id} status=${t.status} shop_no=${t.shop_no}`)
  }
  if (op === "close") {
    const t = await tenantBySlug(container, slug)
    if (t.status !== "closing") {
      await moveTenantStatusWorkflow(container).run({
        input: { tenant_id: t.id, move: "close", actor: "system", note: "deneme" },
      })
      await reissuePlanDocuments(container, [t.id])
    }
    return run(container, slug, "close")
  }
  await run(container, slug, op)
}
