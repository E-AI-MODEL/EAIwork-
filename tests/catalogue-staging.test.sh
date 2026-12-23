#!/usr/bin/env bash
# Integration fixture: real git and exact stage/review code, simulated GitHub API and PR endpoint.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export GITHUB_STEP_SUMMARY="$tmp/summary" STAGING_RECEIPT="$tmp/receipt.json" RUN_ID=123
export MOCK="$tmp" PATH="$tmp/bin:$PATH"
mkdir "$tmp/bin"
cat > "$tmp/bin/gh" <<'MOCKGH'
#!/usr/bin/env bash
set -euo pipefail
case "$1 $2" in
  'api repos/E-AI-MODEL/EAIwork-/actions/workflows/catalogue-role-factory.yml') echo 42;;
  'api repos/E-AI-MODEL/EAIwork-/actions/runs/123')
    jq -n --arg sha "$(cat "$MOCK/sha")" --arg event "${MOCK_EVENT:-schedule}" '{head_sha:$sha,head_branch:"main",event:$event,head_repository:{full_name:"E-AI-MODEL/EAIwork-"},workflow_id:42,status:"completed",conclusion:"success"}';;
  'api repos/E-AI-MODEL/EAIwork-/git/ref/heads/main') cat "$MOCK/sha";;
  'run download') dest="${@: -1}"; cp -a "$MOCK/shelf" "$dest";;
  'auth setup-git') :;;
  'pr list') cat "$MOCK/prs";;
  'pr create')
    [[ " $* " == *' --draft '* && " $* " == *' --head candidate-factory/tree-'* ]]
    [[ "${MOCK_DENY:-0}" == 0 ]] || exit 1
    echo '[{"url":"https://example.invalid/pr/1","state":"OPEN"}]' > "$MOCK/prs"
    echo "https://example.invalid/pr/1"
    echo created >> "$MOCK/pr-created";;
  *) echo "Unexpected gh call: $*" >&2; exit 1;;
esac
MOCKGH
chmod +x "$tmp/bin/gh"
git init -q --bare "$tmp/origin"
mkdir "$tmp/repo"
cd "$tmp/repo"
cp -a "$root/packages" "$root/scripts" "$root/evidence" "$root/technical-knowledge" "$root/.github" "$root/tests" .
cp "$root/package.json" "$root/README.md" .
# The checked-in shelf grows when a candidate PR merges. This story starts from its first three packages.
find evidence/catalogue-role-factory -mindepth 1 -maxdepth 1 ! -name consistency-checker ! -name resource-planner ! -name risk-planner -exec rm -rf {} +
# Exercise the generated README path even on a baseline with a stale section.
printf "\n<!-- staging fixture -->\n" >> README.md
python3 - <<'PYFIX'
from pathlib import Path
p=Path("README.md"); t=p.read_text(); marker="<!-- eaiwork:generated-status:start -->"; assert marker in t; p.write_text(t.replace(marker, marker+"\nFixture stale status",1))
PYFIX
git init -q -b main
git config user.name fixture
git config user.email fixture@example.invalid
git add evidence/catalogue-role-factory README.md
git commit -qm baseline
git remote add origin "$tmp/origin"
git push -q origin main
git rev-parse HEAD > "$MOCK/sha"
echo '[]' > "$MOCK/prs"
node scripts/catalogue-role-factory.ts build evidence/catalogue-role-factory "$MOCK/shelf" >/dev/null
node scripts/catalogue-role-factory.ts review evidence/catalogue-role-factory "$MOCK/shelf" >/dev/null
run() { bash scripts/stage-catalogue-candidate-pr.sh; }
reset() { git reset --hard -q "$(cat "$MOCK/sha")"; }
# Reject wrong trigger; no branch.
if MOCK_EVENT=pull_request run; then echo 'wrong trigger accepted'; exit 1; fi
[[ -z "$(git ls-remote origin 'refs/heads/candidate-factory/*')" ]]
# Fail visibly if PR permission denied; branch exists to allow retry.
if MOCK_DENY=1 run; then echo 'PR denial unexpectedly accepted'; exit 1; fi
[[ "$(git ls-remote origin 'refs/heads/candidate-factory/*' | wc -l)" == 1 ]]
reset
run
reset
run
[[ "$(wc -l < "$MOCK/pr-created")" == 1 ]]
jq -e ' .status=="staged" and .sourceRunId=="123" and (.candidateCommit|length)==40 and (.candidateTree|length)==40 and (.candidateRoles|length)>0' "$STAGING_RECEIPT" >/dev/null
[[ "$(git ls-remote origin 'refs/heads/candidate-factory/*' | wc -l)" == 1 ]]
[[ "$(git ls-remote origin refs/heads/main | cut -f1)" == "$(cat "$MOCK/sha")" ]]
head=$(git ls-remote origin "refs/heads/candidate-factory/*" | cut -f1)
git fetch -q origin "$head"
git diff --name-status "$(cat "$MOCK/sha")" "$head" | grep -Fx $'M\tREADME.md'
# Retrieve the exact candidate bytes from the real remote branch, then use them in the next round.
node scripts/restore-durable-catalogue.ts "$MOCK/shelf" "$STAGING_RECEIPT" 123 "$(cat "$MOCK/sha")" | jq -e '.status=="durable-candidate-restored" and .roles==["phase-planner"] and .files==5'
node scripts/catalogue-role-factory.ts build "$MOCK/shelf" "$MOCK/next" | jq -e '.newRole=="task-decomposer" and (.receipts|any(.worker=="phase-planner" and .origin=="previous-verified-shelf"))'
node scripts/catalogue-role-factory.ts review "$MOCK/shelf" "$MOCK/next" >/dev/null
# An invalid receipt cannot substitute another commit, or add arbitrary paths.
jq '.candidateCommit="0000000000000000000000000000000000000000"' "$STAGING_RECEIPT" > "$MOCK/bad-receipt.json"
if node scripts/restore-durable-catalogue.ts "$MOCK/shelf" "$MOCK/bad-receipt.json" 123 "$(cat "$MOCK/sha")"; then echo 'wrong commit accepted'; exit 1; fi
# A stale run does not stage.
git -c user.name=fixture -c user.email=fixture@example.invalid commit --allow-empty -qm stale-fixture
run
grep -q 'Staging deferred' "$GITHUB_STEP_SUMMARY"
jq -e '.status=="deferred" and .candidateCommit==null' "$STAGING_RECEIPT" >/dev/null
reset
# No work: exact baseline shelf.
rm -rf "$MOCK/shelf"
cp -a evidence/catalogue-role-factory "$MOCK/shelf"
run
grep -q 'No untracked verified candidate' "$GITHUB_STEP_SUMMARY"
jq -e '.status=="no-work" and .candidateCommit==null' "$STAGING_RECEIPT" >/dev/null
# Untrusted modified source is rejected by real trusted stage review.
echo 'void 0;' >> "$MOCK/shelf/resource-planner/worker.ts"
if run; then echo 'modified worker accepted'; exit 1; fi
echo 'catalogue staging integration: trigger rejection, denied PR recovery, idempotency, main unchanged, stale, no work and tamper rejection passed'
