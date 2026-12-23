#!/usr/bin/env bash
# Start the next round, because GitHub skips many scheduled ones. One chain only, at most one start an hour.
set -euo pipefail
say(){ printf '%s\n' "$*"; if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then printf '%s\n' "$*" >> "$GITHUB_STEP_SUMMARY"; fi; }
[[ "${AUTONOMY_ENABLED:-}" == true ]] || { say 'Switch is off: no next round.'; exit 0; }
runs="repos/${GITHUB_REPOSITORY:?}/actions/workflows/autonomous-builder.yml/runs"
ref=${GITHUB_REF_NAME:?}
# Any other unfinished run on this branch, whatever started it, already is the next round.
waiting(){ gh api "$runs?branch=$ref&per_page=30" | jq --argjson me "${GITHUB_RUN_ID:?}" '[.workflow_runs[]|select(.id!=$me and .status!="completed" and (.event=="schedule" or .event=="workflow_dispatch"))]|length'; }
end=$(( ${ROUND_STARTED:?} + ${ROUND_EVERY:-3600} ))
while true; do
  n=$(waiting)
  if (( n > 0 )); then say 'Another round is already waiting.'; exit 0; fi
  now=$(date +%s); if (( now >= end )); then break; fi
  sleep $(( end - now < ${ROUND_POLL:-60} ? end - now : ${ROUND_POLL:-60} ))
done
gh api -X POST "repos/$GITHUB_REPOSITORY/actions/workflows/autonomous-builder.yml/dispatches" -f "ref=$ref"
say 'Next round started.'
