import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {OpsStore} from "../packages/operations/src/store.ts";
import {collectRepoIntake,intakeQueue,workerDirectory} from "../packages/operations/src/repo-intake.ts";
import {reviewRepositories} from "../packages/operations/src/ci-triage.ts";
import {reviewLoop} from "../packages/operations/src/repo-review-loop.ts";
import {applyOps,emptyOps} from "../packages/operations/src/registry.ts";
import {builtinInventory} from "../packages/operations/src/execution.ts";

const repository="Owner/Alpha", workflow="ci.yml", commit="a".repeat(40);
const config={repositories:[{repository,workflow}]};
const inventory=builtinInventory();
function options(conclusion:string,runId=56,jobCommit=commit){
  return {inventory,read:(async(url:string,init:RequestInit)=>{
    assert.match(url,/^https:\/\/api\.github\.com\/repos\/Owner\/Alpha/);
    assert.equal(init.method,"GET");
    if(url.includes("/jobs?"))return Response.json({total_count:2,jobs:[
      {id:123,run_id:runId,head_sha:jobCommit,status:"completed",conclusion,name:"ignored content"},
      {id:124,run_id:runId,head_sha:jobCommit,status:"completed",conclusion:"success"},
    ]});
    if(!url.includes("/actions/"))return Response.json({full_name:repository,default_branch:"main"});
    return Response.json({workflow_runs:[{id:runId,event:"push",status:"completed",conclusion,
      head_sha:commit,head_branch:"main",head_repository:{full_name:repository}}]});
  }) as typeof fetch};
}
const fixture={repository,workflow,commit,runId:56,kind:"ci-report" as const};

test("a failed CI run becomes a bounded follow-up in the same round and is not repeated",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"eai-triage-"));
  let ops=new OpsStore(dir);
  try{
    const first=await reviewRepositories(ops,config,options("failure"));
    assert.deepEqual(first.reviewed.map(x=>[x.workerId,x.finding.commit,x.outcome]),[["ci-triage",commit,"needs-investigation"]]);
    assert.deepEqual(first.reviewed[0].failedJobs,[{id:123,url:"https://github.com/Owner/Alpha/actions/runs/56/job/123"}]);
    assert.deepEqual(ops.snapshot().history.map(x=>x.event.type),["intake.observe","intake.triaged"]);
    assert.equal(intakeQueue(ops.snapshot(),inventory)[0].disposition,"triaged");
    assert.equal(workerDirectory(ops.snapshot(),inventory).native[0].finished,1);
    ops.close();ops=new OpsStore(dir);
    const second=await reviewRepositories(ops,config,options("failure"));
    assert.deepEqual(second.reviewed,[]);
    assert.deepEqual(second.current,first.reviewed);
    assert.equal(ops.verify().ok,true);
  }finally{ops.close();rmSync(dir,{recursive:true,force:true})}
});

test("interrupted intake resumes only if the failed run is still current",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"eai-triage-"));
  let ops=new OpsStore(dir);
  try{
    await collectRepoIntake(ops,config,options("failure"));
    ops.close();ops=new OpsStore(dir);
    assert.deepEqual((await reviewRepositories(ops,config,options("success",57))).reviewed,[]);
    const mismatched=await reviewRepositories(ops,config,options("failure",56,"b".repeat(40)));
    assert.deepEqual(mismatched.reviewed,[]);
    assert.deepEqual(mismatched.awaitingJobEvidence,[fixture]);
    assert.equal((await reviewRepositories(ops,config,options("failure"))).reviewed.length,1);
  }finally{ops.close();rmSync(dir,{recursive:true,force:true})}
});

test("triage requires trusted actor and original matching intake event",()=>{
  const at=new Date().toISOString();
  const e={id:"test-event",at,actor:{kind:"check" as const,id:"check:ci-triage"},
    event:{type:"intake.triaged" as const,finding:fixture,workerVersion:"1.0.0" as const,outcome:"needs-investigation" as const,jobIds:[123]}};
  assert.throws(()=>applyOps(emptyOps(),e),/exact intake observation/);
  const state=applyOps(emptyOps(),{id:"find",at,actor:{kind:"check",id:"check:repo-intake"},event:{type:"intake.observe",finding:fixture}});
  assert.throws(()=>applyOps(state,{...e,actor:{kind:"person",id:"operator"}}),/invalid CI triage/);
  assert.throws(()=>applyOps(state,{...e,event:{...e.event,finding:{...fixture,commit:"b".repeat(40)}}}),/exact intake/);
  assert.throws(()=>applyOps(applyOps(state,e),{...e,id:"duplicate"}),/unprocessed exact intake/);
});

test("recurring runner awaits each round, keeps one interval and stops cleanly",async()=>{
  const controller=new AbortController(), order:string[]=[];
  let rounds=0;
  await reviewLoop(15,async()=>{
    order.push("start");
    await Promise.resolve();
    order.push("finish");
    if(++rounds===2)controller.abort();
  },controller.signal,async(ms)=>{assert.equal(ms,900000);order.push("wait")});
  assert.deepEqual(order,["start","finish","wait","start","finish"]);
  await assert.rejects(reviewLoop(0,async()=>assert.fail(),controller.signal),/interval/);
});
