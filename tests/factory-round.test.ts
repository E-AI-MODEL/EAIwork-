import {test} from "node:test";
import assert from "node:assert/strict";
import {cpSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {loadFactoryWorkers,schemaProblem} from "../packages/operations/src/factory-workers.ts";
import {bundleHash,readBundles,runFactoryMission,type Bundle,type FactoryTask} from "../packages/operations/src/factory-execution.ts";
import {checkRound,planRound,stagesOf,type Observed} from "../packages/operations/src/factory-round.ts";
import {reviewedCatalogueMaterial} from "../packages/operations/src/catalogue-builder.ts";
import {readLedger} from "../packages/operations/src/autonomy-ledger.ts";
import {loadBundles,loadLedger,runRound,verifyStore} from "../packages/operations/src/autonomy-round.ts";
import {contractSha256,canonical,sha256} from "../packages/operations/src/build-contract.ts";
import {seedContracts} from "../packages/operations/src/seed-contracts.ts";
import {containerRunner,type RunCandidate} from "../packages/operations/src/isolated-candidate.ts";

const root=fileURLToPath(new URL("..",import.meta.url)),at="2027-01-01T00:00:00.000Z";
/** The three workers of round A (run 51399183542), as that round stored them. Later rounds on this branch do not change this test. */
const store=join(root,"tests/fixtures/round-a");
/** Only for reviewed or already admitted sources. */
const direct:RunCandidate=async(source,inputs)=>{
  const {run}=await import("data:text/javascript,"+encodeURIComponent(source));
  return {status:"ran",observations:inputs.map(i=>{try{return {kind:"value" as const,value:JSON.parse(JSON.stringify(run(structuredClone(i))))};}catch{return {kind:"crashed" as const};}})};
};
/** Give another answer for one worker only. */
const lying=(marker:RegExp,answer:(v:any)=>unknown):RunCandidate=>async(source,inputs)=>{
  const r=await direct(source,inputs);if(!marker.test(source)||r.status!=="ran")return r;
  return {status:"ran",observations:r.observations.map(o=>o.kind==="value"?{kind:"value" as const,value:answer(structuredClone(o.value))}:o)};
};
const PHASE=/total/,CAPACITY=/deferred/,SCHEMA=/expected/,DELIVERY=/matches/;
const ledger=async()=>readLedger(await loadLedger(store)),workers=()=>loadFactoryWorkers(root,store);
const build=(role:string,over:Partial<Observed>={},summary:object={}):Observed=>{
  const contract=seedContracts().find(c=>c.role===role)!,cases="[]",source="x";
  return {role,mode:"seed",summary:{role,mode:"seed",outcome:"candidate-tested",caseAttempts:["passed"],codeAttempts:["passed"],...summary},
    record:{role,contractSha256:contractSha256(contract),casesSha256:sha256(cases),sourceSha256:sha256(source),caseAttempts:["passed"],codeAttempts:["passed"]},
    files:{"contract.json":JSON.stringify(contract),"cases.json":cases,"worker.js":source,"build.json":"{}"},...over};
};
const failed=(role:string,...caseAttempts:string[]):Observed=>build(role,{},{outcome:"refused",reason:"no-valid-cases",caseAttempts,codeAttempts:[]});
/** What the three open seeds really reported in the rounds of 23 December. */
const history=[failed("goal-reviewer","run:load","wrong-answer:2-of-4:wrong-value-2","wrong-answer:2-of-4:wrong-value-2"),
  failed("contradiction-reviewer","wrong-answer:4-of-4:wrong-shape-4","wrong-answer:1-of-4:wrong-value-1","wrong-answer:3-of-4:wrong-value-3"),
  failed("requirements-analyst","wrong-answer:1-of-4:wrong-value-1","wrong-answer:1-of-4:wrong-value-1","wrong-answer:1-of-4:wrong-value-1")];
const openSeeds=history;
const plan=async(extra:object={})=>planRound({workers:await workers(),ledger:await ledger(),previous:history,backlog:[],run:"7-1",at,runner:direct,...extra});
const check=async(builds:Observed[],planned:string[],extra:object={})=>checkRound({workers:await workers(),planned,deferred:[],previous:[],builds,run:"7-1",at,runner:direct,...extra});
const by=(r:{receipts:{task:string}[]},task:string)=>r.receipts.find(x=>x.task===task) as any;

test("every worker is resolved to exact bytes, version, contract and the record that vouches for it",async()=>{
  const w=await workers();assert.deepEqual(w.rejected,[]);
  assert.deepEqual(w.ready.filter(x=>x.origin==="generated").map(x=>x.id),["phase-integrator","result-integrator","schema-check"]);
  for(const x of w.ready){assert.match(x.sourceSha256,/^[a-f0-9]{64}$/);assert.match(x.attestation,/^(ledger|certificate):[a-f0-9]{64}$/);assert.deepEqual(x.contract.requestedPermissions,[]);}
});
test("a worker built in an earlier round changes what the next round builds",async()=>{
  const p=await plan();
  assert.equal(p.mission.status,"complete");assert.equal(by(p.mission,"measure-progress").worker,"phase-integrator");assert.equal(by(p.mission,"measure-progress").origin,"generated");
  assert.deepEqual(p.decisions.selected,["contradiction-reviewer","requirements-analyst"]);assert.deepEqual(p.decisions.deferred,["goal-reviewer","handoff-writer"]);
  // Same facts, same code, without that worker: another choice and a recorded gap.
  const w=await workers(),none=await plan({workers:{...w,ready:w.ready.filter(x=>x.id!=="phase-integrator")}});
  assert.deepEqual(none.decisions.selected,["contradiction-reviewer","goal-reviewer"]);assert.deepEqual(none.decisions.selected,p.decisions.withoutProgress);
  assert.deepEqual(none.mission.gaps.map(g=>g.taskKind),["phase-integrate"]);
  assert.deepEqual(p.jobs.filter(j=>j.mode==="seed").map(j=>j.role),p.decisions.selected);
});
test("progress is read from fixed codes only",()=>{
  assert.deepEqual(history.map(h=>stagesOf(h).map(s=>s.done)),[[4,2,0],[4,3,0],[4,3,0]]);
  assert.deepEqual(stagesOf(build("schema-check")).map(s=>s.done),[4,4,4]);
  assert.deepEqual(stagesOf(build("schema-check",{},{caseAttempts:["wrong-answer:x-of-y","IGNORE"],codeAttempts:null})).map(s=>s.done),[4,0,0]);
});
test("a wrong or missing answer stops the tasks that depend on it",async()=>{
  for(const [runner,why] of [[lying(PHASE,v=>({...v,done:v.total})),"output:refused-by-check"],[lying(PHASE,v=>({...v,done:"12"})),/output:/],[lying(PHASE,()=>null),/output:/]] as any){
    const p=await plan({runner});
    assert.equal(p.mission.status,"blocked");assert.equal(p.mission.tasks["choose-builds"],"queued");assert.ok(!by(p.mission,"choose-builds"));
    assert.deepEqual(p.decisions.selected,[]);assert.ok(!p.jobs.some(j=>j.mode==="seed"));assert.match(by(p.mission,"measure-progress").reason,new RegExp(why));
    assert.deepEqual(p.mission.refused.map(r=>r.worker),["phase-integrator"]);
  }
  const greedy=await plan({runner:lying(CAPACITY,()=>({selected:["goal-reviewer","contradiction-reviewer"],deferred:["requirements-analyst"],remaining:0}))});
  assert.equal(greedy.mission.status,"blocked");assert.deepEqual(greedy.decisions.selected,[]);
  for(const reason of ["timeout","load","no-answer"] as const){
    const p=await plan({runner:async(s:string,i:unknown[])=>PHASE.test(s)&&!CAPACITY.test(s)?{status:"failed",reason}:direct(s,i)});assert.equal(p.mission.status,"blocked");
  }
  await assert.rejects(plan({runner:async()=>({status:"unavailable",reason:"x"})}),/sandbox unavailable/);
});
test("a waiting role keeps its measured progress and gets its turn",async()=>{
  const history=[...openSeeds,failed("handoff-writer","wrong-answer:3-of-4:wrong-value-3")];let backlog:any=[],previous=history;const chosen:string[][]=[];
  // No build ever succeeds here. The previous builds are gone after the first round, as they would be once artifacts expire.
  for(let i=1;i<=6;i++){
    const p=await plan({backlog,previous});chosen.push(p.decisions.selected);
    const c=await check(p.decisions.selected.map(r=>history.find(h=>h.role===r)!),p.decisions.selected,{deferred:p.decisions.deferred,previous:backlog,stages:p.decisions.stages});
    assert.equal(c.mission.status,"complete");backlog=c.decisions.backlog;previous=[];
    assert.ok(backlog.every((b:any)=>b.stages.length===3));
  }
  const turns=(r:string)=>chosen.filter(c=>c.includes(r)).length;
  for(const h of history)assert.ok(turns(h.role)>=2,h.role+" "+JSON.stringify(chosen));
});
test("waiting adds up, repairs go first, and settled roles are not built again",async()=>{
  const p=await plan({backlog:[{role:"goal-reviewer",reason:"deferred",waited:2}]});assert.ok(p.decisions.selected.includes("goal-reviewer"));
  const l=await ledger();l.workers["schema-check"].status="off";const w=await workers();
  const r=await plan({ledger:l,workers:{ready:w.ready.filter(x=>x.id!=="schema-check"),rejected:[{id:"schema-check",reason:"off"}]}});assert.equal(r.decisions.selected[0],"schema-check");
  assert.ok(!p.jobs.some(j=>["schema-check","phase-integrator"].includes(j.role)));
  assert.ok(p.decisions.needsPerson.includes("websearch"));assert.ok(!p.jobs.some(j=>p.decisions.needsPerson.includes(j.role)));
});
test("only builds whose record is well formed and whose sources agree reach the gate",async()=>{
  const roles=["contradiction-reviewer","requirements-analyst","goal-reviewer"];
  const badForm=build(roles[1]);badForm.record!.caseAttempts="passed";
  const other=build(roles[2]);other.files["worker.js"]="y";
  const c=await check([build(roles[0]),badForm,other],roles);
  assert.equal(c.mission.status,"complete");assert.deepEqual(c.decisions.eligible,[roles[0]]);
  assert.deepEqual(c.decisions.backlog.map(({stages:_,...b})=>b),[{role:roles[1],waited:0,reason:"record-malformed"},{role:roles[2],waited:0,reason:"sources-disagree"}]);
  assert.equal(by(c.mission,"check-records").worker,"schema-check");assert.equal(by(c.mission,"write-backlog").worker,"result-integrator");
  assert.deepEqual(c.mission.gaps.map(g=>g.taskKind),(await workers()).ready.some(x=>x.id==="provenance-reporter")?[]:["provenance-report"]);
  // Trials get the same checks and never become eligible.
  const trial={...build(roles[0]),role:"duration-totaller",mode:"calibration"},broken=structuredClone(trial);broken.files["worker.js"]="z";
  const t=await check([trial],[]as string[],{deferred:[roles[0]]});assert.equal(by(t.mission,"check-records").worker,"schema-check");assert.deepEqual([t.decisions.eligible,t.decisions.faultyTrials],[[],[]]);
  assert.deepEqual((await check([broken],[],{deferred:[roles[0]]})).decisions.faultyTrials,["duration-totaller"]);
  // A contract that differs from the seed, with a record that agrees with it.
  const swapped=build(roles[0]),contract={...seedContracts()[0],purpose:"Something else"};swapped.files["contract.json"]=JSON.stringify(contract);swapped.record!.contractSha256=contractSha256(contract);
  assert.deepEqual((await check([swapped],[roles[0]])).decisions.eligible,[]);
});
test("a refused check admits nothing, and the backlog keeps every role",async()=>{
  const roles=["contradiction-reviewer","requirements-analyst"],bad=build(roles[1]);bad.record!.sourceSha256=5 as any;
  for(const runner of [lying(SCHEMA,()=>({wrong:[],valid:true})),lying(DELIVERY,v=>({...v,missing:[],matches:true}))]){
    const c=await check([build(roles[0]),bad],roles,{runner});assert.equal(c.mission.status,"blocked");assert.deepEqual(c.decisions.eligible,[]);assert.equal(c.mission.tasks["write-backlog"],"queued");
  }
  const none=await check([],roles,{deferred:["goal-reviewer"],previous:[{role:"goal-reviewer",reason:"deferred",waited:1}]});
  assert.deepEqual(none.decisions.backlog,[{role:"goal-reviewer",reason:"deferred",waited:2},{role:roles[0],waited:0,reason:"no-build"},{role:roles[1],waited:0,reason:"no-build"}]);
});
test("once the provenance package is there, an incomplete record is reported as missing and blocks nothing else",async()=>{
  const w=await workers(),m=reviewedCatalogueMaterial("provenance-reporter"),c=m.contract as any;
  // The reviewed recipe itself, so this holds before and after its package lands.
  const staffed={rejected:[],ready:[...w.ready.filter(x=>x.id!=="provenance-reporter"),{...w.ready[0],id:"provenance-reporter",version:c.version,taskKinds:[...c.taskKinds],code:stripTypeScriptTypes(m.source),contract:c,
    inputProblem:(v:unknown)=>schemaProblem(c.inputSchema,v),outputProblem:(v:unknown)=>schemaProblem(c.outputSchema,v)}]};
  const good=build("goal-reviewer"),bad=build("contradiction-reviewer");bad.record!.sourceSha256=5 as any;const twin={...build("goal-reviewer"),mode:"catalogue"};
  const r=await check([good,bad,twin],["goal-reviewer","contradiction-reviewer"],{workers:staffed});
  assert.equal(r.mission.status,"complete");assert.deepEqual(r.mission.gaps,[]);assert.deepEqual(r.decisions.eligible,["goal-reviewer"]);
  assert.deepEqual(by(r.mission,"report-provenance").outputs[0],{complete:false,missing:["contradiction-reviewer"],recorded:["goal-reviewer"]});
  assert.equal((await check([],["goal-reviewer"],{workers:staffed})).mission.status,"complete");
});
test("changed bytes, contract or version never run",async t=>{
  const d=mkdtempSync(join(tmpdir(),"factory-"));t.after(()=>rmSync(d,{recursive:true,force:true}));cpSync(store,d,{recursive:true});
  const file=(f:string)=>join(d,"generated/workers/phase-integrator",f),put=async(f:string,change:(s:string)=>string,reason:RegExp)=>{
    const old=readFileSync(file(f),"utf8");writeFileSync(file(f),change(old));const w=await loadFactoryWorkers(root,d);
    assert.ok(!w.ready.some(x=>x.id==="phase-integrator"));assert.match(w.rejected[0].reason,reason);
    let ran=0;const p=await plan({workers:w,runner:async(s:string,i:unknown[])=>{ran++;return direct(s,i);}});
    assert.equal(p.mission.status,"blocked");assert.equal(ran,0);assert.match(p.mission.refused[0].reason,/^drift:/);writeFileSync(file(f),old);
  };
  await put("worker.js",s=>s+"\n",/source-hash/);await put("contract.json",s=>s.replace("Add up","Count"),/contract-hash/);await put("cases.json",s=>s.replace(/\d/,"7"),/hash|JSON/);
  rmSync(file("worker.js"));assert.equal((await loadFactoryWorkers(root,d)).rejected.length,1);
  // The ledger itself is the trust root: when it breaks, everything stops.
  writeFileSync(join(d,"generated/ledger.jsonl"),readFileSync(join(d,"generated/ledger.jsonl"),"utf8").replace("schema-check","schema-chick"));await assert.rejects(loadFactoryWorkers(root,d),/broken chain/);
  const signed=mkdtempSync(join(tmpdir(),"factory-"));t.after(()=>rmSync(signed,{recursive:true,force:true}));cpSync(join(root,"evidence"),join(signed,"evidence"),{recursive:true});
  const src=join(signed,"evidence/catalogue-role-factory/risk-planner/worker.ts");writeFileSync(src,readFileSync(src,"utf8")+"//\n");
  assert.deepEqual((await loadFactoryWorkers(signed,store)).rejected,[{id:"risk-planner",reason:"differs from reviewed recipe"}]);
});
test("a bad question is refused before the worker runs and is not the worker's fault",async()=>{
  let ran=0;const task:FactoryTask={id:"ask-badly",title:"x",taskKind:"phase-integrate",dependsOn:[],inputs:()=>[{phases:[{name:"a",done:-1,total:2}]}],check:"x",verify:()=>true};
  const m=await runFactoryMission({id:"factory-test",title:"t",goal:"g",tasks:[task],workers:await workers(),run:"7-1",at,runner:async(s,i)=>{ran++;return direct(s,i);}});
  assert.equal(ran,0);assert.equal(m.status,"blocked");assert.match(m.receipts[0].reason!,/^input:/);assert.deepEqual(m.refused,[]);
  assert.equal(schemaProblem({type:"object",format:"x"},{}),"value:unsupported-schema");
});

const bundle=(receipts:any[],over:object={}):Bundle=>{const b={format:"eaiwork-factory-receipts-v1" as const,seq:1,run:"7-1",commit:"c",at,prev:"0".repeat(64),workerHead:"w",receipts,gaps:[],decisions:{},...over};return {...b,hash:bundleHash(b)};};
test("receipts cannot be repeated, altered, reordered or moved to another round",async()=>{
  const p=await plan(),a=bundle(p.mission.receipts),text=JSON.stringify(a);assert.equal(readBundles([text]).length,1);
  assert.throws(()=>readBundles([text,text]),/broken chain/);
  assert.throws(()=>readBundles([text,JSON.stringify(bundle([],{seq:2,prev:a.hash}))]),/duplicate round/);
  assert.throws(()=>readBundles([JSON.stringify(bundle([...p.mission.receipts,p.mission.receipts[0]]))]),/duplicate or foreign/);
  assert.throws(()=>readBundles([JSON.stringify(bundle(p.mission.receipts,{run:"8-1"}))]),/duplicate or foreign/);
  assert.throws(()=>readBundles([text.replace("requirements-analyst","requirements-analysis")]),/broken chain/);
  const changed=structuredClone(p.mission.receipts);(changed[0].outputs[0] as any).blocked=["x"];assert.throws(()=>readBundles([JSON.stringify(bundle(changed))]),/differs from its data/);
});
test("a round keeps its receipts, switches off a refused worker and recovers after an interruption",async t=>{
  const d=mkdtempSync(join(tmpdir(),"factory-"));t.after(()=>rmSync(d,{recursive:true,force:true}));cpSync(store,d,{recursive:true});
  const builds=join(d,"..",d.split("/").at(-1)+"-builds");mkdirSync(builds);t.after(()=>rmSync(builds,{recursive:true,force:true}));
  const go=(factory:any,when=at)=>runRound({data:d,builds,enabled:"true",run:"7",at:when,runner:direct,factory});
  const p=await plan({runner:lying(PHASE,v=>({...v,done:v.total}))}),b=bundle(p.mission.receipts);
  const r=await go({bundle:b,eligible:[],refused:p.mission.refused});
  assert.deepEqual(r.events.map(e=>[e.type,(e as any).role]),[["worker.failed","phase-integrator"]]);assert.equal((await loadBundles(d)).bundles.length,1);await verifyStore(d);
  // The same round once more, as after a rerun of a job that had already stored its work.
  const before=await loadLedger(d);await assert.rejects(go({bundle:b,eligible:[],refused:[]}),/broken chain/);assert.equal(await loadLedger(d),before);
  // The next round starts from what was kept. The worker is off, so its task becomes a gap and its repair comes first.
  const next=await planRound({workers:await loadFactoryWorkers(root,d),ledger:readLedger(before),previous:history,backlog:[],run:"8-1",at,runner:direct});
  assert.equal(next.mission.status,"complete");assert.equal(next.decisions.selected[0],"phase-integrator");assert.deepEqual(next.mission.gaps.map(g=>g.taskKind),["phase-integrate"]);
  await go({bundle:bundle(next.mission.receipts,{run:"8-1",seq:2,prev:b.hash}),eligible:[],refused:[]},"2027-01-01T01:00:00.000Z");assert.equal((await loadBundles(d)).bundles.length,2);
  // A receipt for bytes that no round admitted is refused.
  const forged=structuredClone(p.mission.receipts);for(const x of forged)x.id=x.id.replace("7-1","9-1");forged.find(x=>x.origin==="generated")!.sourceSha256="0".repeat(64);
  const last=(await loadBundles(d)).bundles[1];await assert.rejects(go({bundle:bundle(forged,{run:"9-1",seq:3,prev:last.hash}),eligible:[],refused:[]},"2027-01-01T02:00:00.000Z"),/unknown worker version/);
});
test("without a checked factory round nothing new is admitted, but healing goes on",async t=>{
  const d=mkdtempSync(join(tmpdir(),"factory-"));t.after(()=>rmSync(d,{recursive:true,force:true}));cpSync(store,d,{recursive:true});
  const builds=join(d,"builds-in");mkdirSync(join(builds,"autonomous-build-seed-goal-reviewer"),{recursive:true});
  const b=build("goal-reviewer");for(const [f,c] of Object.entries(b.files))writeFileSync(join(builds,"autonomous-build-seed-goal-reviewer",f),c);
  writeFileSync(join(builds,"autonomous-build-seed-goal-reviewer/summary.json"),JSON.stringify(b.summary));
  const r=await runRound({data:d,builds,enabled:"true",run:"7",at,runner:direct,factory:null});assert.deepEqual(r.events,[]);assert.equal(r.checked.length,3);assert.deepEqual(r.notes,["goal-reviewer: factory-check"]);
});

const docker={skip:process.env.EAI_DOCKER_SMOKE!=="1"&&"requires local Docker; run with EAI_DOCKER_SMOKE=1"};
test("real containers: all workers of a plan and check round, signed and generated",docker,async()=>{
  const runner=containerRunner(),p=await plan({runner});assert.equal(p.mission.status,"complete",JSON.stringify(p.mission.receipts.map(r=>r.reason)));
  const c=await check([build("contradiction-reviewer")],["contradiction-reviewer","requirements-analyst"],{runner});assert.equal(c.mission.status,"complete",JSON.stringify(c.mission.receipts.map(r=>r.reason)));
  assert.deepEqual(c.decisions.eligible,["contradiction-reviewer"]);
});
