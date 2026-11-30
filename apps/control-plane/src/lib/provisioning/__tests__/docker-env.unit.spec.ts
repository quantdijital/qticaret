import { checkDockerProvisionerEnv, dockerAdminUrlProblem } from "../docker-env"

const ADMIN = "postgres://qt_provisioner:pw@postgres:5432/postgres"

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

  it("is refused with docker (not implemented yet), required by it, and read with it only", () => {
    expect(issuesOf({})).toEqual([])
    expect(issuesOf({ CP_PROVISIONER: "local" })).toEqual([])
    expect(issuesOf({ CP_PROVISIONER: "docker" })).toEqual([
      "CP_PROVISIONER: docker is not implemented yet (F16.4: no DockerProvisioner)",
      "CP_DOCKER_PG_ADMIN_URL: is required with CP_PROVISIONER=docker",
    ])
    expect(issuesOf({ CP_PROVISIONER: "docker", CP_DOCKER_PG_ADMIN_URL: ADMIN })).toEqual([
      "CP_PROVISIONER: docker is not implemented yet (F16.4: no DockerProvisioner)",
    ])
    expect(issuesOf({ CP_PROVISIONER: "local", CP_DOCKER_PG_ADMIN_URL: ADMIN })).toEqual([
      "CP_DOCKER_PG_ADMIN_URL: is read with CP_PROVISIONER=docker only",
    ])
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
