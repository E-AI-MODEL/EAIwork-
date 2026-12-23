import {test} from "node:test";
import assert from "node:assert/strict";
import {cp,mkdtemp,mkdir,readFile,readdir,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildRound,reviewRound,reviewShelf,stageRepoPatch,factoryPlan} from "../scripts/catalogue-role-factory.ts";
const shelf="evidence/catalogue-role-factory",first3=["consistency-checker","resource-planner","risk-planner"];
/** The checked-in shelf grows when a candidate PR merges, so the story starts from its first three packages. */
const start=async(root:string)=>{const dir=join(root,"start");for(const id of first3)await cp(join(shelf,id),join(dir,id),{recursive:true});return dir;};

test("verified output changes the next round's build; restored code is never imported",async()=>{
 const root=await mkdtemp(join(tmpdir(),"catalogue-next-phase-")),a=join(root,"a"),b=join(root,"b"),c=join(root,"c"),d=join(root,"d");
 try{const seed=await start(root);
 const first=await buildRound(seed,a);assert.equal(first.newRole,"phase-planner");assert.ok(first.knowledge?.selected.some(r=>r.id==="manifest-before-evaluation"));
 assert.deepEqual(first.blockedByDependencies,["provenance-reporter","task-decomposer"]);
 assert.equal(first.planning.worker,"resource-planner");
 assert.equal(first.planning.origin,"previous-verified-shelf");
 assert.equal((await reviewRound(seed,a)).verified.length,4);
 const second=await buildRound(a,b);assert.equal(second.newRole,"task-decomposer");
 const phase=second.receipts.find(r=>r.worker==="phase-planner")!;
 assert.equal(phase.origin,"previous-verified-shelf");
 assert.deepEqual(phase.output.phases,[["task-decomposer"],["provenance-reporter"]]);
 assert.deepEqual(second.blockedByDependencies,["provenance-reporter"]);
 assert.deepEqual(second.planning.output.selected,["task-decomposer"]);
 assert.equal((await reviewRound(a,b)).verified.length,5);
 const third=await buildRound(b,c);assert.equal(third.newRole,"provenance-reporter");assert.ok(third.knowledge?.selected.some(r=>r.id==="evidence-ledger-integrity"));
 const decomposed=third.receipts.find(r=>r.worker==="task-decomposer")!;
 assert.deepEqual(decomposed.output.tasks,[{id:"provenance-reporter:build",dependsOn:[]},{id:"provenance-reporter:review",dependsOn:["provenance-reporter:build"]}]);
 assert.deepEqual(third.receipts.find(r=>r.worker==="phase-planner")!.output.phases,[["provenance-reporter:build"],["provenance-reporter:review"]]);
 assert.equal((await reviewRound(b,c)).verified.length,6);
 const fourth=await buildRound(c,d);assert.equal(fourth.state,"no-new-implementation");assert.equal(fourth.newRole,null);assert.equal(fourth.knowledge,null);
 assert.deepEqual(fourth.receipts.find(r=>r.worker==="provenance-reporter")!.output,{complete:true,missing:[],recorded:["task-decomposer","phase-planner","risk-planner","resource-planner"]});
 const last=await reviewRound(c,d);assert.equal(last.queue.length,56);assert.ok(last.queue.some(r=>r.state==="held"));assert.equal(last.activations,0);
 assert.deepEqual(await readFile(join(a,"phase-planner","certificate.json")),await readFile(join(d,"phase-planner","certificate.json")));
 const recorded=JSON.parse(await readFile(join(d,"round.json"),"utf8"));recorded.receipts[0].outputSha256="0".repeat(64);await writeFile(join(d,"round.json"),JSON.stringify(recorded));await assert.rejects(reviewRound(c,d));
 // The bad downloaded source must not be executed or silently replaced.
 await writeFile(join(c,"phase-planner","worker.ts"),"throw new Error('drift');");await assert.rejects(reviewRound(b,c),/source drift/);await assert.rejects(buildRound(c,join(root,"bad")),/source drift/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test("checked-in candidate proof matches reviewed recipe and separate fixture",async()=>{
 const roles=(await reviewShelf(shelf)).map(r=>r.role);assert.deepEqual(roles,(await readdir(shelf)).sort());for(const id of first3)assert.ok(roles.includes(id),id);});

test("actual reviewed policy, not first eligible item, selects the next role; staging produces only missing repo files",async()=>{
 const root=await mkdtemp(join(tmpdir(),"catalogue-stage-test-")),empty=join(root,"seed"),a=join(root,"a"),stage=join(root,"stage");
 try{await mkdir(empty);
 const first=await buildRound(empty,a);assert.equal(first.newRole,"phase-planner");
 assert.equal(first.planning.origin,"checked-in-bootstrap");
 const input=first.planning.input as {tasks:{id:string,priority:number}[]};
 assert.equal(input.tasks[0].id,"consistency-checker");assert.notEqual(first.newRole,input.tasks[0].id);
 assert.deepEqual(first.planning.output.selected,["phase-planner"]);await reviewRound(empty,a);
 const result=await stageRepoPatch(a,empty,stage);assert.deepEqual(result.roles,["phase-planner"]);assert.equal(result.commit,null);const patch=await readFile(join(stage,"candidate.patch"),"utf8");assert.equal((patch.match(/^diff --git/gm)??[]).length,5);assert.match(patch,/worker.ts/);assert.match(patch,/certificate.json/);
 assert.equal((await stageRepoPatch(a,a,join(root,"none"))).state,"no-untracked-candidate");
 assert.deepEqual(factoryPlan(["phase-planner"]).find(x=>x.id==="provenance-reporter")!.dependsOn,["task-decomposer"]);
 }finally{await rm(root,{recursive:true,force:true});}
});
