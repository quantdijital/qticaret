#!/usr/bin/env bash
# Usage: ci-unit.sh <group>   (TURBO_FILTER: the changed packages' filter, or empty)
# Runs one group's unit tests, side by side with the other groups' jobs
# (adr/0081): the backend, the panel, the storefront, and the rest. Of the
# group only the packages the push can reach run (scripts/ci-changes.sh).
set -euo pipefail

# "backend 2/3": a shard of the backend's tests, a job each
# (scripts/ci-unit-groups.mjs). "storefront+packages": two groups in one job.
# "<group> changed": only the test files a test-only branch changed (CI_ONLY)
group="${1%% *}"
shard=""
[ "$1" != "$group" ] && shard="${1#* }"
filter="${TURBO_FILTER:-}"

# In each shard, three jest workers on the runner's four cores (apps/backend
# test:unit; unset, as on a laptop, it keeps one process, --runInBand). The
# unit tests that reach Redis key it by a random prefix, servers listen on
# port 0 and files go to mkdtemp folders: nothing shared between workers.
# jest keeps its cache where ci.yml restores it from the last run
extra=()
if [ "$group" = "backend" ]; then
  export TEST_UNIT_WORKERS="${TEST_UNIT_WORKERS:-3}"
  extra+=("--cacheDirectory=$HOME/.cache/jest-backend")
fi
if [ -n "$shard" ] && [ "$shard" != "changed" ]; then
  extra+=("--shard=$shard")
fi

# shellcheck disable=SC2086
all="$(pnpm --silent turbo run test $filter --dry=json | node -e '
  let text = ""
  process.stdin.on("data", (chunk) => (text += chunk))
  process.stdin.on("end", () => {
    const plan = JSON.parse(text)
    const names = plan.tasks.filter((task) => task.task === "test" && task.command !== "<NONEXISTENT>")
    console.log(names.map((task) => task.package).join("\n"))
  })
')"

in_one_group() {
  case "$2" in
    backend) [ "$1" = "@qticaret/backend" ] ;;
    panel) [ "$1" = "@qticaret/panel" ] ;;
    storefront) [ "$1" = "@qticaret/storefront" ] ;;
    packages)
      [ "$1" != "@qticaret/backend" ] && [ "$1" != "@qticaret/panel" ] && [ "$1" != "@qticaret/storefront" ]
      ;;
    *)
      echo "ci-unit: unknown group $2" >&2
      exit 2
      ;;
  esac
}

# A package of any of the job's groups ("storefront+packages")
in_group() {
  local one
  for one in ${group//+/ }; do
    if in_one_group "$1" "$one"; then
      return 0
    fi
  done
  return 1
}

args=()
while IFS= read -r package; do
  [ -z "$package" ] && continue
  if in_group "$package"; then
    args+=("--filter=$package")
  fi
done <<<"$all"

if [ "${#args[@]}" -eq 0 ]; then
  echo "ci-unit: nothing of '$group' is touched by this push"
  exit 0
fi
# "backend changed": the branch changed only tests (CI_ONLY, the plan of
# scripts/ci-test-only.mjs); each package runs its changed test files, or all
# of its tests when a helper of unknown readers changed
if [ "$shard" = "changed" ]; then
  status=0
  for package in "${args[@]#--filter=}"; do
    tests=()
    while IFS= read -r line; do
      [ -n "$line" ] && tests+=("$line")
    done < <(node "$(dirname "$0")/ci-test-only.mjs" --args unit "$package")
    [ "${#tests[@]}" -eq 0 ] && continue
    [ "${tests[0]}" = "all" ] && tests=()
    echo "ci-unit: $package -> ${tests[*]:-all of its tests}"
    # The backend's jest cache (extra); its workers come from the environment
    [ "$package" = "@qticaret/backend" ] && tests+=("${extra[@]}")
    if [ "${#tests[@]}" -gt 0 ]; then
      pnpm turbo run test --filter="$package" -- "${tests[@]}" || status=1
    else
      pnpm turbo run test --filter="$package" || status=1
    fi
  done
  exit "$status"
fi

echo "ci-unit: $group${shard:+ (shard $shard)} -> ${args[*]}"
# One package's tests at a time: side by side they starved the UI suites
# past their per-test timeout on a four-core runner
#
# A full run (dev, main, by hand: no filter) runs every test afresh. Some
# tests read another package's files without depending on it (the backend's
# reserved storefront routes, the panel's copy of the feature list), so
# turbo's cache, which knows a package by its own files, would replay their
# last green over a change it cannot see. A branch's run keeps the cache.
[ -z "$filter" ] && args+=("--force")
if [ "${#extra[@]}" -gt 0 ]; then
  pnpm turbo run test --continue --concurrency=1 "${args[@]}" -- "${extra[@]}"
else
  pnpm turbo run test --continue --concurrency=1 "${args[@]}"
fi
