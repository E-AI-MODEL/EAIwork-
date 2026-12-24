#!/usr/bin/env bash
# Runs only trusted checkout code. The retrieved shelf is data, never a checkout.
set -euo pipefail
trap 'printf "Staging failed at line %s; no merge or main write attempted. A candidate branch, if created, is recoverable.\n" "$LINENO" >> "${GITHUB_STEP_SUMMARY:?}"' ERR
summary() { printf '%s\n' "$*" | tee -a "${GITHUB_STEP_SUMMARY:?}"; }
[[ "${RUN_ID:-}" =~ ^[1-9][0-9]{0,18}$ ]]
repo=E-AI-MODEL/EAIwork-
workflow=$(gh api "repos/$repo/actions/workflows/catalogue-role-factory.yml" --jq '.id')
sha=$(git rev-parse HEAD)
run=$(gh api "repos/$repo/actions/runs/$RUN_ID")
# Independently verify the trigger against API metadata, even on manual retry.
jq -e --arg repo "$repo" --argjson workflow "$workflow" '.head_branch == "main" and .event == "schedule" and .head_repository.full_name == $repo and .workflow_id == $workflow and .status == "completed" and .conclusion == "success"' <<< "$run" >/dev/null
receipt() {
  local state="$1" branch="${2:-}" tree="${3:-}" commit="${4:-}" roles="${5:-[]}"
  jq -n --arg status "$state" --arg run "$RUN_ID" --arg source "$(jq -r .head_sha <<< "$run")" --arg main "$sha" --arg branch "$branch" --arg tree "$tree" --arg commit "$commit" --argjson roles "$roles" '{status:$status,sourceRunId:$run,sourceMainSha:$source,checkoutSha:$main,candidateBranch:($branch|select(length>0)//null),candidateTree:($tree|select(length>0)//null),candidateCommit:($commit|select(length>0)//null),candidateRoles:$roles}' > "${STAGING_RECEIPT:?}"
}
main_sha() { gh api "repos/$repo/git/ref/heads/main" --jq '.object.sha'; }
if [[ "$(jq -r .head_sha <<< "$run")" != "$sha" || "$(main_sha)" != "$sha" ]]; then
  receipt deferred
  summary "Staging deferred: run $RUN_ID is not based on current main. Next scheduled run must rebuild or reconcile."
  exit 0
fi
# Do not execute artifact source; trusted stage command independently checks bytes and tests recipe fixtures.
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
gh run download "$RUN_ID" --repo "$repo" --name verified-catalogue-role-shelf --dir "$work/shelf"
node scripts/catalogue-role-factory.ts stage "$work/shelf" "$work/stage" | tee -a "$GITHUB_STEP_SUMMARY"
if [[ ! -f "$work/stage/candidate.patch" ]]; then receipt no-work; summary 'No untracked verified candidate; no branch or PR created.'; exit 0; fi
git apply --check "$work/stage/candidate.patch"
git apply "$work/stage/candidate.patch"
npm run readme:update
npm run readme:check
git add -- evidence/catalogue-role-factory/ README.md
git diff --cached --name-status | awk 'BEGIN{n=0} {if($1=="M" && $2=="README.md")next;if($1!="A" || $2 !~ /^evidence\/catalogue-role-factory\/[a-z0-9-]+\/(worker\.ts|contract\.json|manifest\.json|certificate\.json|public\.pem)$/) exit 1;n++} END{if(!n)exit 1}'
roles=$(jq -ce '[.roles[] | select(type=="string" and test("^[a-z0-9-]+$"))]' "$work/stage/stage.json")
tree=$(git write-tree)
[[ "$tree" =~ ^[0-9a-f]{40}$ ]]
# Content-addressed branch: repeated executions with the same staged tree reuse it.
branch="candidate-factory/tree-$tree"
[[ "$(main_sha)" == "$sha" ]]
gh auth setup-git
remote=$(git ls-remote origin "refs/heads/$branch")
if [[ -n "$remote" ]]; then
  git fetch --no-tags origin "refs/heads/$branch"
  [[ "$(git rev-parse FETCH_HEAD^{tree})" == "$tree" && "$(git log -1 --format=%P FETCH_HEAD)" == "$sha" ]]
  candidate_commit=$(git rev-parse FETCH_HEAD)
  summary "Verified existing candidate branch: $branch"
else
  git -c user.name='EAIwork candidate factory' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit -m "Archive independently reviewed catalogue candidates from run $RUN_ID"
  # Creation only; never update an existing branch, even on a race.
  git push --force-with-lease="refs/heads/$branch:" origin "HEAD:refs/heads/$branch"
  candidate_commit=$(git rev-parse HEAD)
  summary "Created candidate branch: $branch"
fi
[[ "$(main_sha)" == "$sha" ]]
existing=$(gh pr list --repo "$repo" --base main --head "$branch" --state all --json url,state --limit 100)
if [[ "$(jq length <<< "$existing")" != 0 ]]; then
  receipt staged "$branch" "$tree" "$candidate_commit" "$roles"
  summary "Existing candidate PR (not reopened or merged): $(jq -c . <<< "$existing")"
  exit 0
fi
# If repository policy denies PR creation, fail visibly. Never broaden permissions.
gh pr create --repo "$repo" --base main --head "$branch" --draft --title "Archive verified catalogue candidates from run $RUN_ID" --body "Adds exact reviewed fixture packages from scheduled run $RUN_ID. No production trust or activation. The autonomous builder takes over these packages after its own review and tests, and then closes this pull request (proposal 0006). Nobody has to merge it." | tee -a "$GITHUB_STEP_SUMMARY"
receipt staged "$branch" "$tree" "$candidate_commit" "$roles"
