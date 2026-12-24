import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fixedRoutes,ownPackages,PACKAGE_FILES,PACKAGE_ROOT,routeChanges,type Change} from "../packages/operations/src/factory-changes.ts";
import type {FactoryWorkers} from "../packages/operations/src/factory-workers.ts";
import {shapeProblem,contractSha256} from "../packages/operations/src/build-contract.ts";
import {seedContracts} from "../packages/operations/src/seed-contracts.ts";
import {gapAssignments} from "../packages/operations/src/factory-round.ts";
import type {RunCandidate} from "../packages/operations/src/isolated-candidate.ts";

const repo="o/r",at="2027-01-01T00:00:00.000Z",whole=(role:string)=>PACKAGE_FILES.map(f=>({filename:PACKAGE_ROOT+"/"+role+"/"+f,status:"added"})),readme={filename:"README.md",status:"modified"};
const pr=(over:any={})=>({user:{login:"github-actions[bot]"},base:{ref:"main"},changed_files:6,head:{ref:"candidate-factory/tree-"+"a".repeat(40),repo:{full_name:repo}},...over});
const change=(id:string,allowed:boolean,...missing:string[]):Change=>({id,number:1,branch:"b",sha:"s",allowed,reason:allowed?null:"other-files",roles:missing,missing});
const changes=[change("pr-1",true,"a"),change("pr-2",true),change("pr-3",false)];
test("only the factory's own change with whole packages is its business",()=>{
  assert.deepEqual(ownPackages(pr(),[readme,...whole("a")],repo),{roles:["a"]});
  for(const other of [{user:{login:"someone"}},{base:{ref:"dev"}},{head:{ref:"feat/x",repo:{full_name:repo}}},{head:{...pr().head,repo:{full_name:"fork/r"}}},{head:{...pr().head,repo:null}}])
    assert.deepEqual(ownPackages(pr(other),[readme,...whole("a")],repo),{reason:"not-from-the-factory"});
  const why=(files:any[])=>ownPackages(pr({changed_files:files.length}),files,repo);
  assert.deepEqual(ownPackages(pr({changed_files:200}),[readme,...whole("a")],repo),{reason:"incomplete-file-list"});
  assert.deepEqual(why([readme]),{reason:"incomplete-package"});assert.deepEqual(why(whole("a").slice(1)),{reason:"incomplete-package"});
  for(const f of [{filename:".github/workflows/x.yml",status:"added"},{filename:PACKAGE_ROOT+"/a/extra.ts",status:"added"},{filename:PACKAGE_ROOT+"/b/worker.ts",status:"modified"},{filename:"README.md",status:"removed"}])assert.deepEqual(why([...whole("a"),f]),{reason:"other-files"});
});
const contract=seedContracts().find(c=>c.role==="handoff-writer")!;
const staffed=():FactoryWorkers=>({rejected:[],ready:[{id:"handoff-writer",version:"0.1.0",taskKinds:["handoff-write"],origin:"generated",sourceSha256:"1".repeat(64),contractSha256:contractSha256(contract),attestation:"ledger:x",code:"x",
  contract:{id:"handoff-writer",version:"0.1.0",name:"x",specialization:"x",taskKinds:["handoff-write"],inputSchema:contract.input,outputSchema:contract.output,tools:[],requestedPermissions:[],modelPolicy:{preferred:"deterministic"},testSuite:"x",stopConditions:["x"]} as any,
  inputProblem:v=>shapeProblem(contract.input,v),outputProblem:v=>shapeProblem(contract.output,v)}]});
const says=(answer:(i:any)=>unknown):RunCandidate=>async(_s,inputs)=>({status:"ran",observations:inputs.map(i=>({kind:"value" as const,value:answer(i)}))});
const route=(workers:FactoryWorkers,runner:RunCandidate,list=changes)=>routeChanges({changes:list,workers,run:"7-1",at,runner});
test("the worker decides, and its answer is checked against the fixed rule",async()=>{
  const good=fixedRoutes(changes);assert.deepEqual(good,{land:["pr-1"],close:["pr-2"],hold:["pr-3"]});
  const r=await route(staffed(),says(i=>{assert.deepEqual(i.changes[0],{id:"pr-1",allowed:true,missing:1});return good;}));
  assert.equal(r.decisions.by,"handoff-writer");assert.deepEqual(r.decisions.land,["pr-1"]);assert.deepEqual(r.decisions.reasons,{"pr-3":"other-files"});assert.equal(r.mission.receipts[0].result,"accepted");
});
test("a wrong, missing or broken answer changes nothing and is held against the worker",async()=>{
  for(const runner of [says(()=>({land:["pr-1","pr-3"],close:["pr-2"],hold:[]})),says(()=>({land:[],close:[],hold:[]})),says(()=>null),(async()=>({status:"failed",reason:"timeout"})) as RunCandidate]){
    const r=await route(staffed(),runner);assert.deepEqual([r.decisions.land,r.decisions.close,r.decisions.by],[[],[],"nobody"]);assert.deepEqual(r.decisions.hold,["pr-1","pr-2","pr-3"]);assert.equal(r.mission.refused[0].worker,"handoff-writer");
  }
});
test("without the worker the fixed rule goes on and the factory is asked to build it",async()=>{
  const r=await route({ready:[],rejected:[]},says(()=>null));assert.equal(r.decisions.by,"fixed-rule");assert.deepEqual(r.decisions.land,["pr-1"]);
  assert.equal(gapAssignments(r.mission.gaps)[0].role,"handoff-writer");
  // Built before but no longer the same bytes: that is damage, not a gap.
  const drift=await route({ready:[],rejected:[{id:"handoff-writer",reason:"source-hash"}]},says(()=>null));assert.equal(drift.decisions.by,"nobody");assert.deepEqual(drift.decisions.land,[]);
  const quiet=await route(staffed(),says(()=>null),[]);assert.deepEqual(quiet.mission.receipts,[]);assert.equal(quiet.mission.status,"complete");
});
test("closing is a separate job that cannot write code",()=>{
  const y=readFileSync(new URL("../.github/workflows/autonomous-builder.yml",import.meta.url),"utf8");assert.equal((y.match(/pull-requests: write/g)??[]).length,1);
  const job=y.slice(y.indexOf("\n  close:\n"),y.indexOf("\n  next:\n"));assert.match(job,/pull-requests: write/);assert.doesNotMatch(job,/contents: write|docker/);assert.match(job,/github\.ref == 'refs\/heads\/main'/);
});
