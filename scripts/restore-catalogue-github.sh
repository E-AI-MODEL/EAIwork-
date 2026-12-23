#!/usr/bin/env bash
# Read-only discovery of the staging receipt of the verified previous scheduled run.
set -euo pipefail
repo=E-AI-MODEL/EAIwork-
[[ "${PREVIOUS_RUN:-}" =~ ^[1-9][0-9]{0,18}$ ]]
source=$(gh api "repos/$repo/actions/runs/$PREVIOUS_RUN" --jq '.head_sha')
[[ "$source" =~ ^[0-9a-f]{40}$ ]]
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
# Limit discovery; skipped staging workflows can have a green run but no receipt.
runs=$(gh api "repos/$repo/actions/workflows/catalogue-candidate-pr.yml/runs?branch=main&status=success&per_page=12" --jq '.workflow_runs[] | select(.event=="workflow_run" or .event=="workflow_dispatch") | .id')
for id in $runs; do
  [[ "$id" =~ ^[1-9][0-9]{0,18}$ ]]
  info=$(gh api "repos/$repo/actions/runs/$id/artifacts?name=catalogue-staging-receipt")
  count=$(jq -r '.total_count' <<< "$info")
  if [[ "$count" == 0 ]]; then continue; fi
  jq -e '.total_count==1 and .artifacts[0].expired==false and .artifacts[0].size_in_bytes<20000' <<< "$info" >/dev/null || continue
  gh run download "$id" --repo "$repo" --name catalogue-staging-receipt --dir "$work/$id"
  rec="$work/$id/catalogue-staging-receipt.json"
  [[ -f "$rec" && ! -L "$rec" && "$(wc -c < "$rec")" -lt 16000 ]]
  if jq -e --arg prior "$PREVIOUS_RUN" '.sourceRunId==$prior and .status=="staged"' "$rec" >/dev/null; then
    # Public repository; exact data only, no checkout. Existing read token is used if needed.
    node scripts/restore-durable-catalogue.ts .role-prior "$rec" "$PREVIOUS_RUN" "$source" | tee .durable-source.json | tee -a "$GITHUB_STEP_SUMMARY"
    exit 0
  fi
done
# Compatibility for pre-staging runs or a delayed/denied archive: preserve reviewed artifact evidence,
# but explicitly distinguish this from a verified durable Git restore.
jq -n --arg run "$PREVIOUS_RUN" '{status:"verified-artifact-only",sourceRunId:$run,roles:[]}' | tee .durable-source.json | tee -a "$GITHUB_STEP_SUMMARY"
