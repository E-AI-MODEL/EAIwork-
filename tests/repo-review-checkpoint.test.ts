import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {priorRun,checkpointAvailable,initialBootstrapCandidates,journalAbsent} from "../scripts/repo-review-checkpoint.ts";

const context={repository:"E-AI-MODEL/EAIwork-",ref:"refs/heads/main",runNumber:7,runAttempt:1};
const run=(id:number,run_number:number,extra={})=>({id,run_number,head_branch:"main",
  head_repository:{full_name:context.repository},event:"schedule",status:"completed",conclusion:"success",...extra});

test("checkpoint selection uses the newest prior successful own main run, never a fork or PR",()=>{
  assert.equal(priorRun([
    run(75,7),run(86,6,{head_repository:{full_name:"Someone/Copy"}}),
    run(87,6,{event:"pull_request"}),run(88,6,{head_branch:"working"}),
    run(89,6,{conclusion:"failure"}),run(20,2),run(45,5,{event:"workflow_dispatch"}),
  ],context),45);
  assert.throws(()=>priorRun([run(7,7)],context),/not found/);
  assert.throws(()=>priorRun([], {...context,runAttempt:2}),/invalid/);
  assert.equal(priorRun([run(1,1)],{...context,runNumber:1}),null);
  assert.throws(()=>priorRun([], {...context,ref:"refs/heads/work"}),/invalid/);
});

test("a missing, expired, wrong-name, oversized or ambiguous checkpoint cannot bootstrap another run",()=>{
  const artifact={id:123,name:"repo-review-journal",expired:false,size_in_bytes:1000};
  assert.equal(checkpointAvailable([artifact]),true);
  assert.equal(checkpointAvailable([]),false);
  assert.equal(checkpointAvailable([{...artifact,expired:true}]),false);
  assert.equal(checkpointAvailable([{...artifact,name:"test-build"}]),false);
  assert.equal(checkpointAvailable([{...artifact,size_in_bytes:8_000_001}]),false);
  assert.equal(checkpointAvailable([artifact,{...artifact,id:222,expired:true}]),false);
});

test("scheduled pilot is main-only, reads GitHub and brings forward only the operations journal",()=>{
  const y=readFileSync(new URL("../.github/workflows/repo-review.yml",import.meta.url),"utf8");
  assert.match(y,/cron: '13 4 \* \* \*'/);
  assert.match(y,/contents: read\s+actions: read/);
  assert.match(y,/github\.repository == 'E-AI-MODEL\/EAIwork-' && github\.ref == 'refs\/heads\/main'/);
  assert.match(y,/cancel-in-progress: false/);
  assert.match(y,/path: \|\s+\.review-journal\/worker-events\.head\s+\.review-journal\/worker-events\.jsonl/);
  assert.match(y,/persist-credentials: false/);
  assert.doesNotMatch(y,/pull_request_target|write:|git push/);
  assert.match(y,/EAI_REQUIRE_WORKER_CERTIFICATE: '1'/);
  assert.match(y,/openssl genpkey -algorithm ED25519 -out "\$keys\/sign\.pem"/);
  const uses=y.split("\n").filter(l=>l.includes("uses:"));
  assert.equal(uses.length,8);
  assert.ok(uses.every(l=>/@[0-9a-f]{40}(?:\s|$)/.test(l)));
});

test("the separate catalogue review job does not get the Builder private key",()=>{
  const y=readFileSync(new URL("../.github/workflows/repo-review.yml",import.meta.url),"utf8");
  const verifier=y.split("\n  review-catalogue:\n")[1];
  assert.ok(verifier);
  assert.match(verifier,/needs: public-pilot/);
  assert.match(verifier,/catalog-review/);
  assert.doesNotMatch(verifier,/sign\.pem|SIGN_KEY|round-key/);
  // The key comes from the job that made it, never from the files under review.
  assert.match(verifier,/VERIFY_KEY: \$\{\{ needs\.public-pilot\.outputs\.verify_key \}\}/);
  assert.doesNotMatch(y.split("uses: actions/upload-artifact").slice(1).join(),/sign\.pem/);
});

test("no workflow waits for a key that a person has to store",()=>{
  const dir=new URL("../.github/workflows/",import.meta.url);
  for(const f of readdirSync(dir))assert.doesNotMatch(readFileSync(new URL(f,dir),"utf8"),/\bsecrets(\.|\[|: *inherit)(?!GITHUB_TOKEN)/,f);
});

test("the first start needs a complete failed history, not a person",()=>{
  const retry={...context,runNumber:3};
  const first=run(50793545827,1,{conclusion:"failure"});
  const second=run(999,2,{conclusion:"failure"});
  const current=run(1000,3,{status:"in_progress",conclusion:null,event:"workflow_dispatch"});
  const rows=[current,second,first];
  assert.deepEqual(initialBootstrapCandidates(rows,retry,"workflow_dispatch",3),[999,50793545827]);
  assert.deepEqual(initialBootstrapCandidates(rows,retry,"schedule",3),[999,50793545827]);
  assert.throws(()=>initialBootstrapCandidates(rows,retry,"pull_request",3),/original main run/);
  assert.throws(()=>initialBootstrapCandidates(rows,retry,"workflow_dispatch",4),/complete/);
  assert.throws(()=>initialBootstrapCandidates([current,second],retry,"workflow_dispatch",2),/refused/);
  assert.throws(()=>initialBootstrapCandidates([current,{...second,conclusion:"success"},first],retry,"workflow_dispatch",3),/refused/);
  assert.throws(()=>initialBootstrapCandidates([current,{...second,head_repository:{full_name:"Someone/Copy"}},first],retry,"workflow_dispatch",3),/refused/);
  assert.throws(()=>initialBootstrapCandidates(rows,{...retry,runAttempt:2},"workflow_dispatch",3),/original main run/);
  // What happened on 24 December 2026: runs 8 to 11 were on another branch, so main went from 7 to 12.
  const gap=[run(51668305097,12,{status:"in_progress",conclusion:null}),...[7,6,5,4,3,2].map(n=>run(900+n,n,{conclusion:"failure"})),first],twelve={...retry,runNumber:12};
  assert.deepEqual(initialBootstrapCandidates(gap,twelve,"schedule",8),[907,906,905,904,903,902,50793545827]);
  // A hidden run, a success or a run of another branch in that list still stops it.
  assert.throws(()=>initialBootstrapCandidates(gap,twelve,"schedule",9),/complete/);
  for(const other of [{conclusion:"success"},{conclusion:"cancelled"},{head_branch:"trial/keys"}])
    assert.throws(()=>initialBootstrapCandidates(gap.map(r=>r.run_number===5?{...r,...other}:r),twelve,"schedule",8),/refused/);
  assert.equal(journalAbsent([],0),true);
  assert.equal(journalAbsent([],1),false);
  assert.equal(journalAbsent([{name:"repo-review-journal",expired:true}],1),false);
});
