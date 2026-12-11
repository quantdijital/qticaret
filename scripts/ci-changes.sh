#!/usr/bin/env bash
# What a CI run needs to check (adr/0081). A branch runs what its changes can
# reach; dev and main run everything.
#
# Writes to $GITHUB_OUTPUT:
#   code=true|false     - anything but notes changed (false: every job skips)
#   integration=<JSON list> - the integration jobs: the backend's suites when
#                         the backend's packages changed, the control plane's
#                         when it or a workspace it depends on did; [] = none
#   e2e=<JSON list>     - the panel's e2e jobs (a real backend serving the
#                         panel): ["1","2"] its two groups, ["changed"] only
#                         the changed files, [] none
#   filter=<turbo args> - lint, typecheck and unit tests only for the changed
#                         packages and those that depend on them; empty = all
#   unit=<JSON list>    - the unit test jobs (ci-unit.sh groups) those packages
#                         reach (scripts/ci-unit-groups.mjs); [] = none
#   only=<JSON>         - set when the branch changed only tests: which files
#                         each job runs (scripts/ci-test-only.mjs); empty
#                         otherwise
#
# Everything runs on dev and main, on a manual run, and whenever a file
# outside the workspaces' own folders changed (the lockfile, the CI, turbo or
# the root package.json): such a change can reach every package. A branch
# whose every change is a test file runs only those tests (adr/0081 Ek
# 2026-12-11). Main skips everything when its head is the tree dev's CI
# already passed (CI_DEV_GREEN).
#
# The checkout has the whole history (fetch-depth: 0). CI_LAST_GREEN is the
# head of the branch's last green run, asked of the API on dev and main;
# CI_DEV_GREEN, on main, a commit with main's tree that passed on dev.
set -euo pipefail

out="${GITHUB_OUTPUT:-/dev/stdout}"
scripts="$(dirname "$0")"
groups="$scripts/ci-unit-groups.mjs"
# The integration jobs (ci.yml's `integration` matrix), each a `suite`: the
# backend's HTTP shards and its modules suite, and the control plane's shards
http_suites='"HTTP 1/9","HTTP 2/9","HTTP 3/9","HTTP 4/9","HTTP 5/9","HTTP 6/9","HTTP 7/9","HTTP 8/9","HTTP 9/9"'
backend_suites="$http_suites,\"modules\""
control_plane_suites='"control plane 1/2","control plane 2/2"'
e2e_groups='["1","2"]'
only=""
answer() {
  {
    echo "code=$1"
    echo "integration=$2"
    echo "e2e=$3"
    echo "filter=$4"
    echo "unit=$5"
    echo "only=$only"
  } >>"$out"
  echo "ci-changes: code=$1 integration=$2 e2e=$3 filter='$4' unit=$5 ($6)"
  [ -n "$only" ] && echo "ci-changes: only these tests: $only"
  exit 0
}
# An assignment of its own, so a failing node stops the script (set -e)
full() {
  local all
  all="$(node "$groups" --all)"
  answer true "[$backend_suites,$control_plane_suites]" "$e2e_groups" "" "$all" "$1"
}

# A rename is a removal and an addition: a backend file moved under docs/ or
# into the storefront still counts as a backend change (its old path is listed)
changed() { git diff --name-only --no-renames "$1" HEAD; }

# Files that never change what a check sees
quiet='^(progress/|docs/|adr/)|\.md$'
# ...but for data a backend test reads: our sales site's profile (its unit spec)
loud='^docs/gecis/qticaret-site/profil/.*\.json$'
# The files among `$1` a check sees, one per line (empty: only notes)
relevant_of() {
  grep -Ev "$quiet" <<<"$1" || true
  grep -E "$loud" <<<"$1" || true
}
# Folders whose packages the backend does not depend on (its integration
# suites cannot see a change there)
no_backend='^(apps/storefront/|apps/panel/|apps/control-plane/|apps/control-plane-panel/|packages/ui/|packages/themes/|packages/admin-ui/)'
# ...and of those, the ones the panel's e2e does not run either
no_e2e='^(apps/storefront/|apps/control-plane/|apps/control-plane-panel/|packages/ui/|packages/themes/)'

ref="${GITHUB_REF_NAME:-}"
event="${GITHUB_EVENT_NAME:-push}"
[ "$event" = "workflow_dispatch" ] && full "manual run"

if [ "$ref" = "dev" ] || [ "$ref" = "main" ]; then
  # Main is moved to a dev commit dev's CI has already passed: the same tree
  # needs no second run (ci.yml's dev-green step finds it)
  dev_green="${CI_DEV_GREEN:-}"
  if [ "$ref" = "main" ] && [ -n "$dev_green" ] &&
    [ "$(git rev-parse "$dev_green^{tree}" 2>/dev/null)" = "$(git rev-parse 'HEAD^{tree}')" ]; then
    answer false "[]" "[]" "" "[]" "main's tree already passed on dev at ${dev_green:0:9}"
  fi
  # Skipped only when nothing but notes came since the last GREEN run, not
  # since the last push: a notes push that cancels a code push's run in
  # progress must not stand in for it (the next run still sees that code)
  green="${CI_LAST_GREEN:-}"
  if [ -n "$green" ] && git cat-file -e "$green^{commit}" 2>/dev/null &&
    git merge-base --is-ancestor "$green" HEAD; then
    since="$(changed "$green")"
    if [ -n "$since" ] && [ -z "$(relevant_of "$since")" ]; then
      answer false "[]" "[]" "" "[]" "only notes on $ref since its last green run ${green:0:9}"
    fi
  fi
  full "branch $ref"
fi

git rev-parse --verify --quiet origin/oguzhan/ci-deneme-taban >/dev/null || full "dev not fetched"
base="$(git merge-base HEAD origin/oguzhan/ci-deneme-taban)" || full "no merge base with dev"
files="$(changed "$base")"
[ -z "$files" ] && full "no changed files"

relevant="$(relevant_of "$files")"
[ -z "$relevant" ] && answer false "[]" "[]" "" "[]" "only notes changed"
if grep -Ev '^(apps|packages)/' <<<"$relevant" >/dev/null; then
  full "a file outside the workspaces changed"
fi

# Only tests changed: those tests, and static on the changed packages alone
# (no package imports another's tests, so their dependents see no change)
plan="$(node "$scripts/ci-test-only.mjs" <<<"$relevant")"
if [ -n "$plan" ]; then
  {
    read -r unit
    read -r integration
    read -r e2e
    read -r only
  } <<<"$plan"
  integration="${integration//\"@http\"/$http_suites}"
  integration="${integration//\"@control plane\"/$control_plane_suites}"
  answer true "$integration" "$e2e" "--filter=[$base]" "$unit" "only tests changed since ${base:0:9}"
fi

suites=()
grep -Ev "$no_backend" <<<"$relevant" >/dev/null && suites+=("$backend_suites")
# The control plane's suite: what reaches its package.json's workspaces
# (the control plane itself, sector-packs, server-kit, types, config and what
# they use), found in the workspaces' manifests as for the unit jobs
reaches_cp="$(node "$groups" --reaches @qticaret/control-plane <<<"$relevant")"
[ "$reaches_cp" = true ] && suites+=("$control_plane_suites")
integration="[$(
  IFS=,
  echo "${suites[*]}"
)]"
e2e="[]"
grep -Ev "$no_e2e" <<<"$relevant" >/dev/null && e2e="$e2e_groups"

unit="$(node "$groups" <<<"$relevant")"

answer true "$integration" "$e2e" "--filter=...[$base]" "$unit" "packages changed since ${base:0:9} and their dependents"
