import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {appendFileSync,existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {OpsStore} from "../packages/operations/src/store.ts";
import {evaluateBuiltin,runMissionStep,runMissionUntilBlocked} from "../packages/operations/src/execution.ts";
import {runParallelPureText} from "../packages/operations/src/parallel.ts";
import {MAX_REFUSALS,RefusalLog,type RefusedStart} from "../packages/operations/src/refusals.ts";
import type {OpsActor,OpsEvent,WorkerContract} from "../packages/operations/src/registry.ts";

const human:OpsActor={kind:"person",id:"person:operator"};
const check:OpsActor={kind:"check",id:"check:builtins"};
const runner:OpsActor={kind:"system",id:"system:mission-runner"};
const contract:WorkerContract={id:"text-normalize",version:"1.0.0",name:"text-normalize",specialization:"Fixed text worker",
  taskKinds:["text-normalize"],inputSchema:{type:"object"},outputSchema:{type:"object"},tools:[],requestedPermissions:[],
  modelPolicy:{preferred:"deterministic"},testSuite:"builtin-fixture-v1",stopConditions:["bad-input"]};
const SECRET="vertrouwelijke invoer";

function setup(){
  const dir=mkdtempSync(join(tmpdir(),"eai-refused-"));
  const store=new OpsStore(dir);
  const append=(event:OpsEvent,actor:OpsActor=human)=>store.append({id:"t-"+randomUUID(),at:new Date().toISOString(),actor,event});
  append({type:"worker.register",contract});
  const r=evaluateBuiltin("text-normalize",contract);
  append({type:"quality.record",measurement:{id:"m-1",workerId:contract.id,version:contract.version,taskKind:r.taskKind,
    dataset:r.dataset,suiteVersion:r.suiteVersion,cohort:r.cohort,metric:r.metric,numerator:r.numerator,
    denominator:r.denominator,measuredAt:new Date().toISOString(),evidenceRef:"test:1"}},check);
  append({type:"worker.release",id:contract.id,evidenceRef:"test:1"});
  append({type:"mission.create",plan:{id:"mission-refused",title:"Proef",goal:"Een start weigeren",tasks:[
    {id:"task-one",title:"Een",taskKind:"text-normalize",dependsOn:[],input:{text:SECRET}},
    {id:"task-two",title:"Twee",taskKind:"text-normalize",dependsOn:[],input:{text:SECRET}}]}});
  return {dir,store,append,file:join(dir,"refused-starts.jsonl"),cleanup:()=>{store.close();rmSync(dir,{recursive:true,force:true})}};
}
const start=(taskId:string):OpsEvent=>({type:"task.started",missionId:"mission-refused",taskId,run:{runId:"run-"+randomUUID(),
  workerId:"text-normalize",workerVersion:"1.0.0",adapterId:"text-normalize",inputHash:"a".repeat(64),
  startedAt:new Date().toISOString(),verification:"not-evaluated"}});

test("a start refused by a pause is recorded, and the journal itself does not change",()=>{
  const ctx=setup();
  try{
    ctx.append({type:"mission.pause",missionId:"mission-refused"});
    const before=readFileSync(join(ctx.dir,"worker-events.jsonl"),"utf8");
    assert.throws(()=>ctx.append(start("task-one"),runner),/mission paused/);
    assert.equal(readFileSync(join(ctx.dir,"worker-events.jsonl"),"utf8"),before);
    const [refused]=ctx.store.refusedStarts();
    assert.deepEqual(refused.event,{type:"start.refused",attempted:"task.started",missionId:"mission-refused",taskId:"task-one",reason:"mission paused"});
    assert.equal(refused.actor.id,"system:mission-runner");
    const last=JSON.parse(before.trimEnd().split("\n").at(-1)!);
    assert.deepEqual(refused.after,{seq:last.seq,hash:last.hash});
    assert.deepEqual(ctx.store.verify().refusedStarts,{ok:true,entries:1,full:false});
  }finally{ctx.cleanup()}
});
test("the runners record what they refuse before the journal is asked",async()=>{
  const ctx=setup();
  try{
    ctx.append({type:"mission.pause",missionId:"mission-refused"});
    assert.throws(()=>runMissionStep(ctx.store,"mission-refused"),/mission paused/);
    await assert.rejects(runParallelPureText(ctx.store,"mission-refused"),/pause or stop/);
    assert.deepEqual(ctx.store.refusedStarts("mission-refused").map(r=>[r.event.attempted,r.event.taskId,r.event.reason]),
      [["task.started",null,"mission paused"],["task.lease.claim",null,"mission paused"]]);
    assert.deepEqual(ctx.store.refusedStarts("mission-other"),[]);
  }finally{ctx.cleanup()}
});
test("a full run that is refused at once is recorded, with the same answer as before",()=>{
  const ctx=setup();
  try{
    ctx.append({type:"mission.pause",missionId:"mission-refused"});
    const answer=runMissionUntilBlocked(ctx.store,"mission-refused");
    assert.equal(answer.stopReason,"review-required");
    assert.deepEqual(answer.batches,[]);
    assert.deepEqual(ctx.store.refusedStarts().map(r=>[r.event.attempted,r.event.reason]),[["task.started","mission paused"]]);
  }finally{ctx.cleanup()}
});
test("accepted starts and other refused events leave no line",()=>{
  const ctx=setup();
  try{
    ctx.append(start("task-one"),runner);
    assert.throws(()=>ctx.append({type:"mission.pause",missionId:"mission-refused"},runner),/person required/);
    assert.equal(existsSync(ctx.file),false);
  }finally{ctx.cleanup()}
});
test("no input and no arbitrary text from the event is copied",()=>{
  const ctx=setup();
  try{
    ctx.append({type:"mission.pause",missionId:"mission-refused"});
    assert.throws(()=>runMissionStep(ctx.store,"mission-refused"));
    assert.throws(()=>ctx.append({...start("task-one"),taskId:"Bel 06-12345678"} as OpsEvent,runner));
    const raw=readFileSync(ctx.file,"utf8");
    assert.equal(raw.includes(SECRET),false);
    assert.equal(raw.includes("06-12345678"),false);
  }finally{ctx.cleanup()}
});
test("the record survives a restart and a changed line stops it without stopping the journal",()=>{
  const ctx=setup();
  try{
    ctx.append({type:"mission.pause",missionId:"mission-refused"});
    assert.throws(()=>ctx.append(start("task-one"),runner));
    ctx.store.close();
    let store=new OpsStore(ctx.dir);
    assert.equal(store.refusedStarts().length,1);
    store.close();
    writeFileSync(ctx.file,readFileSync(ctx.file,"utf8").replace("mission paused","nothing special"));
    store=new OpsStore(ctx.dir);
    const checked=store.verify();
    assert.equal(checked.ok,true);
    assert.equal(checked.refusedStarts.ok,false);
    assert.match(checked.refusedStarts.reason??"",/invalid chain at 1/);
    const before=readFileSync(ctx.file,"utf8");
    assert.throws(()=>store.append({id:"t-next",at:new Date().toISOString(),actor:runner,event:start("task-one")}),/mission paused/);
    assert.equal(readFileSync(ctx.file,"utf8"),before);
    store.append({id:"t-resume",at:new Date().toISOString(),actor:human,event:{type:"mission.resume",missionId:"mission-refused"}});
    store.close();
  }finally{rmSync(ctx.dir,{recursive:true,force:true})}
});
test("a change while running is noticed and never extended",()=>{
  const ctx=setup();
  try{
    ctx.append({type:"mission.pause",missionId:"mission-refused"});
    assert.throws(()=>ctx.append(start("task-one"),runner));
    appendFileSync(ctx.file,"{}\n");
    assert.throws(()=>ctx.append(start("task-one"),runner),/mission paused/);
    assert.equal(ctx.store.verify().refusedStarts.reason,"changed outside writer");
    assert.equal(ctx.store.refusedStarts().length,1);
  }finally{ctx.cleanup()}
});
test("a client that keeps asking cannot fill the disk",()=>{
  const dir=mkdtempSync(join(tmpdir(),"eai-refused-full-"));
  try{
    const log=new RefusalLog(join(dir,"r.jsonl"));
    const entry:RefusedStart={id:"r",at:"2026-12-22T06:00:00Z",actor:runner,after:{seq:0,hash:"0".repeat(64)},
      event:{type:"start.refused",attempted:"task.started",missionId:null,taskId:null,reason:"mission paused"}};
    assert.equal(MAX_REFUSALS,10_000);
    (log as unknown as {lines:unknown[]}).lines.length=MAX_REFUSALS;
    assert.equal(log.record(entry),false);
    assert.equal(log.status().full,true);
  }finally{rmSync(dir,{recursive:true,force:true})}
});
