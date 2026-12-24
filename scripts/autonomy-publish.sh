#!/usr/bin/env bash
# Git side of the autonomous loop. Usage: autonomy-publish.sh open|store|guard|promote DATA_DIR [PLAN]
# DATA_DIR holds the worker branch: generated files only, never code that this script runs.
set -euo pipefail
mode=${1:?mode}; data=${2:?data directory}
branch=autonomy/workers
root=$(git rev-parse --show-toplevel)
remote=${AUTONOMY_REMOTE:-$(git remote get-url origin)}
check=${AUTONOMY_CHECK:-"npm test"}
say(){ printf '%s\n' "$*"; if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then printf '%s\n' "$*" >> "$GITHUB_STEP_SUMMARY"; fi; }
# The token goes in as a one-off header, never into a stored configuration or an address.
git_net(){ if [[ -n "${GH_TOKEN:-}" ]]; then git -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w0)" "$@"; else git "$@"; fi; }
commit(){ git -c user.name='EAIwork autonomy' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit -q "$@"; }
enabled(){ [[ "${AUTONOMY_ENABLED:-}" == true ]] || { say "Switch is off: $mode changes nothing."; exit 0; }; }

case "$mode" in
open)
  if [[ -n "$(git_net ls-remote "$remote" "refs/heads/$branch")" ]]; then
    git_net clone -q --single-branch --branch "$branch" "$remote" "$data"
    # The branch may contain generated files only. Anything else stops the loop.
    if git -C "$data" ls-files | grep -vE '^generated/(ledger\.jsonl|receipts/[0-9]{6}-[0-9]+-[0-9]+\.json|workers/[a-z0-9-]+/(build|cases|contract)\.json|workers/[a-z0-9-]+/worker\.js)$'; then echo 'Unexpected file on the worker branch' >&2; exit 1; fi
    if [[ -n "$(git -C "$data" ls-files -s | grep -v '^100644 ' || true)" ]]; then echo 'Unexpected file type on the worker branch' >&2; exit 1; fi
  else
    git init -q "$data"; git -C "$data" checkout -q -b "$branch"; git -C "$data" remote add origin "$remote"
  fi;;
store)
  enabled
  [[ -d "$data/generated" ]] || { say 'Nothing to store.'; exit 0; }
  cd "$data"; git add -A -- generated
  if git diff --cached --quiet; then say 'Workers unchanged.'; exit 0; fi
  commit -m "Autonomy round ${GITHUB_RUN_ID:-local}"
  # Never forced: if someone else pushed, this round is dropped and the next one starts from their state.
  git_net push -q "$remote" "HEAD:refs/heads/$branch"
  say "Stored on $branch: $(git rev-parse --short HEAD)";;
guard)
  # Is main still healthy after our last promotion? If not, undo exactly that commit.
  last=$(git log -1 --format='%(trailers:key=EAIwork-Promotion,valueonly)' HEAD | head -1)
  if [[ -z "$last" ]]; then say 'Latest commit on main is not a promotion.'; exit 0; fi
  # Twice, so that one unlucky run does not undo good work.
  if (eval "$check") > "${RUNNER_TEMP:-/tmp}/autonomy-guard.log" 2>&1 || (eval "$check") > "${RUNNER_TEMP:-/tmp}/autonomy-guard.log" 2>&1; then say 'Main is healthy after the last promotion.'; exit 0; fi
  tail -40 "${RUNNER_TEMP:-/tmp}/autonomy-guard.log" >&2
  enabled
  bad=$(git rev-parse HEAD); git checkout -q -- .
  git revert --no-commit "$bad"
  commit -m 'Undo the last worker promotion' -m "EAIwork-Undo: $bad"
  git_net push -q "$remote" HEAD:refs/heads/main
  say "Main failed its tests; promotion ${bad:0:7} was undone. Promotions wait for a person.";;
promote)
  enabled
  [[ -f "$data/generated/ledger.jsonl" ]] || { say 'Nothing to promote.'; exit 0; }
  today=$(date -u +%F)
  if [[ "$(git log -1 --grep='^EAIwork-Promotion: ' --date=format:%F --format=%cd HEAD)" == "$today" ]]; then say 'Already promoted today.'; exit 0; fi
  undo=$(git log -1 --grep='^EAIwork-Undo: ' --format=%ct HEAD)
  if [[ -n "$undo" ]]; then
    resumed=$(node -e 'const {readLedger}=await import(process.argv[1]+"/packages/operations/src/autonomy-ledger.ts");const fs=await import("node:fs");const t=readLedger(fs.readFileSync(process.argv[2],"utf8")).resumedPromotionAt;console.log(t?Math.floor(Date.parse(t)/1000):0)' --input-type=module "$root" "$data/generated/ledger.jsonl")
    if (( resumed <= undo )); then say 'A promotion was undone. Start this workflow with resume = promotion to continue.'; exit 0; fi
  fi
  node scripts/autonomy-round.ts verify "$data"
  rm -rf generated/workers generated/receipts generated/ledger.jsonl; mkdir -p generated; cp -R "$data/generated/." generated/
  # A longer history alone is no reason to touch main. A changed set of workers is, and so is a role
  # whose status changes in the README, such as a worker that is now in use.
  roles(){ grep -E '^\| (Planning|Discovery|Analysis|Execution|Review|Integration) \|' README.md || true; }
  before=$(roles)
  # Reviewed packages from the factory's own open changes come along. The README is made here, so it cannot conflict.
  if [[ -n "${3:-}" ]]; then node scripts/factory-changes.ts land "$3"; fi
  npm run -s readme:update
  if [[ -z "$(git status --porcelain --untracked-files=all -- generated/workers evidence)" && "$(roles)" == "$before" ]]; then git checkout -q -- README.md; git checkout -q -- generated 2>/dev/null || true; git clean -fdq -- generated; say 'Main already has these workers.'; exit 0; fi
  if git status --porcelain --untracked-files=all | grep -vE '^(.. (generated/|README\.md$)|\?\? evidence/catalogue-role-factory/[a-z0-9-]+/(certificate\.json|contract\.json|manifest\.json|public\.pem|worker\.ts)$)'; then echo 'Unexpected change' >&2; exit 1; fi
  if ! (eval "$check") > "${RUNNER_TEMP:-/tmp}/autonomy-promote.log" 2>&1; then tail -40 "${RUNNER_TEMP:-/tmp}/autonomy-promote.log" >&2; echo 'Tests failed; nothing was promoted' >&2; exit 1; fi
  npm run -s readme:check
  git add -- generated README.md evidence/catalogue-role-factory
  commit -m 'Add workers that passed the autonomy gate' -m "Tested together with this version of main. A code test, not evidence status or permission to run." -m "EAIwork-Promotion: $(git -C "$data" rev-parse HEAD)"
  # Not forced either: a newer main means these tests no longer count, so wait for the next round.
  git_net push -q "$remote" HEAD:refs/heads/main
  say "Promoted to main: $(git rev-parse --short HEAD)";;
*) echo 'Unknown mode' >&2; exit 2;;
esac
