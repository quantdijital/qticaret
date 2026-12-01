import {
  checkDockerProvisionerEnv,
  dockerAdminUrlProblem,
  dockerRedisAdminUrlProblem,
  internalHostPortProblem,
} from "../docker-env"

const ADMIN = "postgres://qt_provisioner:pw@postgres:5432/postgres"
const REDIS_ADMIN = "redis://qt-provisioner:pw@redis:6379"
const COMPLETE = {
  CP_PROVISIONER: "docker",
  CP_DOCKER_PG_ADMIN_URL: ADMIN,
  CP_DOCKER_REDIS_ADMIN_URL: REDIS_ADMIN,
  CP_DOCKER_S3_ADMIN_URL: "https://FAKEADMINKEY:fake-admin-secret@files.quantticaret.com",
  CP_DOCKER_IMAGE: "qticaret-backend:0.1.0",
  CP_DOCKER_REDIS_IMAGE: "redis:7.4.11-alpine",
  CP_DOCKER_STOREFRONT_IMAGE: "qticaret-storefront:0.1.0",
  CP_DOCKER_NETWORK: "qt-platform",
  CP_DOCKER_STATE_DIR: "/var/lib/qt-control-plane",
  CP_DOCKER_CONTROL_PLANE_URL: "http://control-plane:9100",
  CP_DOCKER_PG_POOLER: "pgbouncer:6432",
}

const issuesOf = (env: Parameters<typeof checkDockerProvisionerEnv>[0]): string[] => {
  const found: string[] = []
  checkDockerProvisionerEnv(env, (path, message) => found.push(`${path}: ${message}`))
  return found
}

describe("the Docker provisioner's Postgres login (F16.4)", () => {
  it.each([
    ADMIN,
    "postgresql://qt_provisioner:pw@pg.platform.internal/postgres",
    "postgres://qt_provisioner@db.platform.local:5433/postgres",
  ])("allows %s", (url) => {
    expect(dockerAdminUrlProblem(url)).toBeNull()
  })

  it.each([
    ["mysql://u:pw@postgres/db", "postgres://"],
    ["not a url", "postgres://"],
    // The pg driver reads host= and sslmode= from the query
    ["postgres://u:pw@postgres/db?host=evil.example.com", "query string"],
    ["postgres://u:pw@postgres/db#x", "query string"],
    // From a container, loopback is the container; addresses and public names are refused
    ["postgres://u:pw@localhost/db", "internal network"],
    ["postgres://u:pw@127.0.0.1/db", "internal network"],
    ["postgres://u:pw@2130706433/db", "internal network"],
    ["postgres://u:pw@0x7f000001/db", "internal network"],
    ["postgres://u:pw@[::1]/db", "internal network"],
    ["postgres://u:pw@10.0.0.5/db", "internal network"],
    ["postgres://u:pw@db.example.com/db", "internal network"],
    // A zone of its own, never the bare namespace, the Docker host or a metadata service
    ["postgres://u:pw@db.internal/db", "internal network"],
    ["postgres://u:pw@host.docker.internal/db", "internal network"],
    ["postgres://u:pw@gateway.docker.internal/db", "internal network"],
    ["postgres://u:pw@metadata.google.internal/db", "internal network"],
    ["postgres://postgres/db", "user and a database"],
    ["postgres://u:pw@postgres", "user and a database"],
  ])("refuses %s", (url, problem) => {
    const answer = dockerAdminUrlProblem(url)
    expect(answer).toContain(problem)
    expect(answer).not.toContain("pw")
  })

  it("is allowed once deployed only, needs its variables, and they are read with it only", () => {
    expect(issuesOf({})).toEqual([])
    expect(issuesOf({ CP_PROVISIONER: "local" })).toEqual([])
    expect(issuesOf({ CP_PROVISIONER: "docker", NODE_ENV: "staging" })).toEqual([
      "CP_DOCKER_PG_ADMIN_URL: is required with CP_PROVISIONER=docker",
      "CP_DOCKER_REDIS_ADMIN_URL: is required with CP_PROVISIONER=docker",
      "CP_DOCKER_S3_ADMIN_URL: is required with CP_PROVISIONER=docker",
      "CP_DOCKER_IMAGE: is required with CP_PROVISIONER=docker",
      "CP_DOCKER_REDIS_IMAGE: is required with CP_PROVISIONER=docker",
      "CP_DOCKER_STOREFRONT_IMAGE: is required with CP_PROVISIONER=docker",
      "CP_DOCKER_NETWORK: is required with CP_PROVISIONER=docker",
      "CP_DOCKER_STATE_DIR: is required with CP_PROVISIONER=docker",
      "CP_DOCKER_CONTROL_PLANE_URL: is required with CP_PROVISIONER=docker",
    ])
    expect(issuesOf({ ...COMPLETE, NODE_ENV: "staging" })).toEqual([])
    for (const NODE_ENV of ["development", "test"]) {
      expect(issuesOf({ ...COMPLETE, NODE_ENV })).toEqual([
        "CP_PROVISIONER: docker is allowed on production and staging only",
      ])
    }
    // An unset NODE_ENV is neither production nor staging (review M1)
    expect(issuesOf({ ...COMPLETE })).toContain(
      "CP_PROVISIONER: docker is allowed on production and staging only"
    )
    expect(issuesOf({ ...COMPLETE, NODE_ENV: "production" })).not.toContain(
      "CP_PROVISIONER: docker is allowed on production and staging only"
    )
    expect(issuesOf({ CP_PROVISIONER: "local", CP_DOCKER_PG_ADMIN_URL: ADMIN })).toEqual([
      "CP_DOCKER_PG_ADMIN_URL: is read with CP_PROVISIONER=docker only",
    ])
    expect(
      issuesOf({ CP_PROVISIONER: "local", CP_DOCKER_IMAGE: "qt:1", NODE_ENV: "development" })
    ).toEqual(["CP_DOCKER_IMAGE: is read with CP_PROVISIONER=docker only"])
  })

  it("checks each value; production runs images pinned by digest only", () => {
    expect(issuesOf({ ...COMPLETE, NODE_ENV: "production" })).toEqual([
      "CP_DOCKER_IMAGE: must be pinned by digest (@sha256:…) in production",
      "CP_DOCKER_REDIS_IMAGE: must be pinned by digest (@sha256:…) in production",
      "CP_DOCKER_STOREFRONT_IMAGE: must be pinned by digest (@sha256:…) in production",
    ])
    const digest = `@sha256:${"a".repeat(64)}`
    expect(
      issuesOf({
        ...COMPLETE,
        NODE_ENV: "production",
        CP_DOCKER_IMAGE: `qticaret-backend:0.1.0${digest}`,
        CP_DOCKER_REDIS_IMAGE: `redis:7.4.11-alpine${digest}`,
        CP_DOCKER_STOREFRONT_IMAGE: `qticaret-storefront:0.1.0${digest}`,
      })
    ).toEqual([])
    expect(
      issuesOf({
        ...COMPLETE,
        NODE_ENV: "staging",
        CP_DOCKER_IMAGE: "--privileged",
        CP_DOCKER_NETWORK: "host network",
        CP_DOCKER_TENANT_ZONE: "internal",
      })
    ).toEqual([
      "CP_DOCKER_IMAGE: must be an image reference",
      "CP_DOCKER_NETWORK: must be a Docker network name",
      "CP_DOCKER_TENANT_ZONE: must be a zone of its own under .internal or .local",
    ])
  })

  it("never takes the control plane's own login as the admin one", () => {
    expect(
      issuesOf({ CP_PROVISIONER: "docker", CP_DOCKER_PG_ADMIN_URL: ADMIN, DATABASE_URL: ADMIN })
    ).toContain("CP_DOCKER_PG_ADMIN_URL: must differ from DATABASE_URL")
    // The same login on another database, scheme or spelling is the same login
    expect(
      issuesOf({
        CP_PROVISIONER: "docker",
        CP_DOCKER_PG_ADMIN_URL: ADMIN,
        DATABASE_URL: "postgresql://qt_provisioner:other@POSTGRES/qticaret_cp",
      })
    ).toContain("CP_DOCKER_PG_ADMIN_URL: must differ from DATABASE_URL")
  })
})

describe("the Docker provisioner's Redis login (F16, per-shop ACL users)", () => {
  it.each([
    REDIS_ADMIN,
    "rediss://qt-provisioner:pw@redis.platform.internal:6380",
    "redis://qt-provisioner:pw@redis:6379/0",
  ])("allows %s", (url) => {
    expect(dockerRedisAdminUrlProblem(url)).toBeNull()
  })

  it.each([
    ["postgres://u:pw@redis/0", "redis://"],
    ["not a url", "redis://"],
    ["redis://u:pw@redis:6379?db=1", "query string"],
    ["redis://u:pw@localhost:6379", "internal network"],
    ["redis://u:pw@10.0.0.5:6379", "internal network"],
    ["redis://u:pw@host.docker.internal:6379", "internal network"],
    ["redis://u:pw@cache.example.com:6379", "internal network"],
    // A named user with its password: never the default user, never none
    ["redis://:pw@redis:6379", "user other than default"],
    ["redis://default:pw@redis:6379", "user other than default"],
    ["redis://qt-provisioner@redis:6379", "user other than default"],
    // Encoded `default`, a shop's own user (ensureUser would reset it)
    ["redis://%64efault:pw@redis:6379", "user other than default"],
    ["redis://qt-s482913:pw@redis:6379", "user other than default"],
    ["redis://u:pw@redis:6379/2", "database 0"],
  ])("refuses %s", (url, problem) => {
    const answer = dockerRedisAdminUrlProblem(url)
    expect(answer).toContain(problem)
    expect(answer).not.toContain("pw")
  })

  it("never takes the control plane's own Redis login as the admin one", () => {
    expect(
      issuesOf({ ...COMPLETE, NODE_ENV: "staging", REDIS_URL: "redis://qt-provisioner:x@REDIS" })
    ).toEqual(["CP_DOCKER_REDIS_ADMIN_URL: must differ from REDIS_URL"])
    expect(
      issuesOf({ ...COMPLETE, NODE_ENV: "staging", REDIS_URL: "redis://qt-cp:x@redis:6379" })
    ).toEqual([])
    expect(
      issuesOf({ ...COMPLETE, NODE_ENV: "staging", REDIS_URL: "redis://qt-s1:x@redis:6379" })
    ).toEqual(["CP_DOCKER_REDIS_ADMIN_URL: REDIS_URL must not log in as a shop's user (qt-s<no>)"])
  })
})

describe("the Docker provisioner's object-store admin key (F16)", () => {
  it("names the variable, never the value, when the URL is not an admin key's", () => {
    expect(
      issuesOf({
        ...COMPLETE,
        NODE_ENV: "staging",
        CP_DOCKER_S3_ADMIN_URL: "https://QTS482913:fake-admin-secret@files.quantticaret.com",
      })
    ).toEqual(["CP_DOCKER_S3_ADMIN_URL: must not be a shop's key (QTS<no>)"])
    const answer = issuesOf({
      ...COMPLETE,
      NODE_ENV: "staging",
      CP_DOCKER_S3_ADMIN_URL: "https://files.quantticaret.com",
    })
    expect(answer).toEqual([
      "CP_DOCKER_S3_ADMIN_URL: must carry the admin access key and secret as user and password",
    ])
  })
})

describe("the Docker shops' pooler (F16.4 review L3)", () => {
  it("is required in production: pg_hba admits a shop's runtime role through it only", () => {
    const withoutPooler = { ...COMPLETE, CP_DOCKER_PG_POOLER: undefined }
    expect(issuesOf({ ...withoutPooler, NODE_ENV: "production" })).toContain(
      "CP_DOCKER_PG_POOLER: is required in production"
    )
    expect(issuesOf({ ...withoutPooler, NODE_ENV: "staging" })).toEqual([])
  })

  it("takes an internal host:port only", () => {
    expect(internalHostPortProblem("pgbouncer:6432")).toBeNull()
    expect(internalHostPortProblem("pool.platform.internal:6432")).toBeNull()
    for (const value of [
      "pgbouncer",
      "pgbouncer:0",
      "pgbouncer:99999",
      "localhost:6432",
      "2130706433:6432",
      "host.docker.internal:6432",
      "metadata.google.internal:80",
      "db.example.com:6432",
    ]) {
      expect(internalHostPortProblem(value)).not.toBeNull()
    }
  })
})
