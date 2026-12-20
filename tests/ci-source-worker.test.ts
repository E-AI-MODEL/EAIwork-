import {test} from "node:test";
import assert from "node:assert/strict";
import {access,mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash,generateKeyPairSync} from "node:crypto";
import {OpsStore} from "../packages/operations/src/store.ts";
import {CI_SOURCE_CANDIDATE,type RepoIntakeFinding} from "../packages/operations/src/intake-record.ts";
import {executeCiCandidate,planRepositoryWorker} from "../packages/operations/src/ci-source-worker.ts";
import {reviewRepositories} from "../packages/operations/src/ci-triage.ts";
import {verifyWorkerBundle} from "../packages/operations/src/worker-certificate.ts";
import {builtinInventory} from "../packages/operations/src/execution.ts";

const repository="Owner/Repo",workflow="ci.yml",commit="a".repeat(40);
const config={repositories:[{repository,workflow}]};
const jobs=[9,20];
function options(runId:number){
  return {inventory:builtinInventory(),read:(async(url:string,init:RequestInit)=>{
    assert.match(url,/^https:\/\/api\.github\.com\/repos\/Owner\/Repo/);
    assert.equal(init.method,"GET");
    if(url.includes("/jobs?"))return Response.json({total_count:2,jobs:jobs.map(id=>({
      id,run_id:runId,head_sha:commit,status:"completed",conclusion:"failure",
    }))});
    if(!url.includes("/actions/"))return Response.json({full_name:repository,default_branch:"main"});
    return Response.json({workflow_runs:[{id:runId,event:"push",status:"completed",conclusion:"failure",
      head_sha:commit,head_branch:"main",head_repository:{full_name:repository}}]});
  }) as typeof fetch};
}
const toInputs=(result:Awaited<ReturnType<typeof reviewRepositories>>)=>
  result.current.map(r=>({finding:r.finding,jobIds:r.failedJobs.map(j=>j.id)}));

test("current CI evidence triggers an actual candidate build and exact-source execution; restart does not duplicate",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"eai-ci-builder-"));
  const out=join(directory,"candidates"),ops=join(directory,"ops");
  let store=new OpsStore(ops);
  try{
    const first=await reviewRepositories(store,config,options(60));
    const issuer={id:"test-ci-issuer",...generateKeyPairSync("ed25519")};
    const built=await executeCiCandidate(store,toInputs(first),out,issuer);
    assert.equal(built.candidate?.certification.state,"signed");
    assert.equal((await verifyWorkerBundle(join(out,"ci-job-brief-1.0.0"),issuer.id,issuer.publicKey)).workerId,"ci-job-brief");
    assert.equal(built.candidate?.passed,5);
    assert.deepEqual(built.newOutputs[0].jobs.map(j=>j.id),jobs);
    assert.equal(built.newOutputs[0].commit,commit);
    const file=join(out,"ci-job-brief-1.0.0","worker.ts");
    assert.equal(createHash("sha256").update(await readFile(file)).digest("hex"),built.candidate.sourceSha256);
    assert.deepEqual(store.snapshot().history.map(x=>x.event.type),["intake.observe","intake.triaged","worker.register","quality.record","worker.release","intake.candidate-output"]);
    store.close();store=new OpsStore(ops);
    const repeated=await reviewRepositories(store,config,options(60));
    assert.deepEqual(await executeCiCandidate(store,toInputs(repeated),out,issuer),{newOutputs:[],candidate:null});
    assert.equal(store.verify().entries,6);
    assert.equal(store.snapshot().workers["ci-job-brief"].stage,"ready");
  }finally{store.close();await rm(directory,{force:true,recursive:true})}
});

test("unrecorded jobs cannot trigger build and a mismatched cached artifact is not executed",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"eai-ci-builder-"));
  const out=join(directory,"candidates"),store=new OpsStore(join(directory,"ops"));
  try{
    const artificial:RepoIntakeFinding={repository,workflow,commit,runId:60,kind:"ci-report"};
    await assert.rejects(executeCiCandidate(store,[{finding:artificial,jobIds:jobs}],out),/matching jobs/);
    await assert.rejects(access(out),/ENOENT/);
    await assert.rejects(executeCiCandidate(store,[{finding:artificial,jobIds:Array(1)}],out),/invalid/);
    const prior=await reviewRepositories(store,config,options(60));
    await executeCiCandidate(store,toInputs(prior),out);
    const file=join(out,CI_SOURCE_CANDIDATE.id+"-"+CI_SOURCE_CANDIDATE.version,"worker.ts");
    await writeFile(file,"throw new Error('not generated');");
    const next=await reviewRepositories(store,config,options(60));
    await assert.rejects(executeCiCandidate(store,toInputs(next),out),/stored candidate differs/);
    assert.equal(store.snapshot().history.filter(e=>e.event.type==="intake.candidate-output").length,1);
    assert.equal(store.snapshot().workers["ci-job-brief"].stage,"quarantined");
    assert.equal(store.snapshot().history.at(-1)?.event.type,"worker.quarantine");
    await assert.rejects(executeCiCandidate(store,toInputs(next),out),/blocked/);
  }finally{store.close();await rm(directory,{force:true,recursive:true})}
});

test("the automatic policy cannot register another contract or grant itself write access",async()=>{
  const {ciWorkerContract,CI_WORKER_POLICY}=await import("../packages/operations/src/ci-worker-contract.ts");
  const {applyOps,emptyOps}=await import("../packages/operations/src/registry.ts");
  const actor={kind:"check" as const,id:CI_WORKER_POLICY.actor};
  const contract=ciWorkerContract();
  assert.throws(()=>applyOps(emptyOps(),{id:"bad",at:"2026-12-20T23:00:00Z",actor,event:{
    type:"worker.register",contract:{...contract,requestedPermissions:["write:repo"]},
  }}),/cannot register another contract/);
  const registered=applyOps(emptyOps(),{id:"reg",at:"2026-12-20T23:00:00Z",actor,event:{type:"worker.register",contract}});
  assert.throws(()=>applyOps(registered,{id:"release",at:"2026-12-20T23:00:01Z",actor,event:{
    type:"worker.release",id:contract.id,version:contract.version,evidenceRef:"untested",
  }}),/cannot release another version or contract/);
});

test("planner builds a missing admitted worker, reuses it on new evidence, and waits otherwise",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"eai-worker-planner-"));
  const out=join(directory,"candidates"),store=new OpsStore(join(directory,"ops"));
  try{
    assert.deepEqual(planRepositoryWorker(store.snapshot(),"unknown",true),{action:"wait",reason:"no-reviewed-recipe"});
    assert.deepEqual(planRepositoryWorker(store.snapshot(),"ci-job-brief",false),{action:"wait",reason:"no-verified-pending-input"});
    const plans:string[]=[];
    const first=await reviewRepositories(store,config,options(60));
    await executeCiCandidate(store,toInputs(first),out,undefined,p=>plans.push(p.action));
    const later=await reviewRepositories(store,config,options(61));
    await executeCiCandidate(store,toInputs(later),out,undefined,p=>plans.push(p.action));
    await executeCiCandidate(store,toInputs(later),out,undefined,p=>plans.push(p.action));
    assert.deepEqual(plans,["build-reviewed-recipe","use-registered","wait"]);
    assert.equal(store.snapshot().history.filter(e=>e.event.type==="worker.register").length,1);
    assert.equal(store.snapshot().history.filter(e=>e.event.type==="intake.candidate-output").length,2);
  }finally{store.close();await rm(directory,{force:true,recursive:true})}
});
