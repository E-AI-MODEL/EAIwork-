import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {OpsStore} from "../packages/operations/src/store.ts";
import {applyOps,emptyOps} from "../packages/operations/src/registry.ts";
import {collectRepoIntake,intakeQueue,workerDirectory} from "../packages/operations/src/repo-intake.ts";
import {inspectMissionWorkerNeedsWithInventory} from "../packages/operations/src/worker-needs.ts";
import {inspectMissionWorkerNeeds} from "../packages/operations/src/orchestrator.ts";
import {builtinInventory} from "../packages/operations/src/execution.ts";

const inventory=builtinInventory();
const repos=["Owner/Alpha","Owner/Beta"];
const config={repositories:repos.map(repository=>({repository,workflow:"ci.yml"}))};
const run=(repository:string,other={})=>({id:42,event:"push",status:"completed",conclusion:"failure",
  head_sha:"a".repeat(40),head_branch:"main",head_repository:{full_name:repository},...other});

test("two repos, fixed GET only, deduplicated after closing and reopening the existing journal",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"eai-intake-"));
  let ops=new OpsStore(directory);
  const read=(async (url:string,init:RequestInit)=>{
    assert.match(url,/^https:\/\/api\.github\.com\/repos\/Owner\/(Alpha|Beta)/);
    assert.equal(init.method,"GET");assert.equal(init.redirect,"error");
    const repository=url.includes("Alpha")?repos[0]:repos[1];
    if(!url.includes("/actions/"))return Response.json({full_name:repository,default_branch:"main"});
    assert.match(url,/branch=main$/);
    return Response.json({workflow_runs:[run(repository,{name:"untrusted free text",display_title:"ignored"})]});
  }) as typeof fetch;
  try{
    const first=await collectRepoIntake(ops,config,{read,inventory});
    assert.deepEqual(first.checked.map(x=>x.status),["recorded","recorded"]);
    assert.deepEqual(first.queue.map(x=>x.disposition),["builder-needed","builder-needed"]);
    assert.equal(JSON.stringify(ops.snapshot()).includes("untrusted free text"),false);
    assert.deepEqual(ops.snapshot().missions,{});
    ops.close();ops=new OpsStore(directory);
    const second=await collectRepoIntake(ops,config,{read,inventory});
    assert.deepEqual(second.checked.map(x=>x.status),["already-recorded","already-recorded"]);
    assert.deepEqual(second.queue,first.queue);
    assert.equal(ops.verify().ok,true);
  }finally{ops.close();rmSync(directory,{recursive:true,force:true})}
});

test("mismatched repository and branch remain unknown, not a second job",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"eai-intake-"));
  const ops=new OpsStore(directory);
  try{
    const read=(async(url:string)=>{
      const repository=url.includes("Alpha")?repos[0]:repos[1];
      if(!url.includes("/actions/"))return Response.json({full_name:repository,default_branch:"main"});
      return Response.json({workflow_runs:[repository===repos[0]?run("Other/Repo"):run(repository,{head_branch:"feature"})]});
    }) as typeof fetch;
    const result=await collectRepoIntake(ops,config,{read,inventory});
    assert.deepEqual(result.checked.map(r=>r.status),["unavailable","unavailable"]);
    assert.deepEqual(intakeQueue(ops.snapshot(),inventory),[]);
    await assert.rejects(collectRepoIntake(ops,{repositories:[{repository:"Owner/Alpha",workflow:"../ci.yml"}]},{read,inventory}),/invalid/);
  }finally{ops.close();rmSync(directory,{recursive:true,force:true})}
});

test("worker directory doesn't confuse designs with active versions",()=>{
  const result=workerDirectory(emptyOps(),inventory);
  assert.equal(result.designs.length,56);
  assert.deepEqual(result.workers,[]);
});

test("CSV vacancy is unsupported locally but buildable at a host declaring the recipe",()=>{
  const id="mission-intake-placement";
  const state=applyOps(emptyOps(),{id:"create",at:new Date().toISOString(),
    actor:{kind:"person",id:"person:test"},event:{type:"mission.create",plan:{
      id,title:"Dashboard",goal:"Test the runtime inventory",
      tasks:[{id:"task-build",title:"CSV",taskKind:"csv-dashboard",dependsOn:[],input:{text:"a,b\n1,2"}}],
    }}});
  assert.equal(inspectMissionWorkerNeeds(state,id).needs[0].status,"unsupported");
  assert.equal(inspectMissionWorkerNeedsWithInventory(state,id,inventory).needs[0].status,"buildable");
  assert.equal(inspectMissionWorkerNeedsWithInventory(state,id,inventory,["csv-dashboard"]).needs[0].status,"buildable");
});
