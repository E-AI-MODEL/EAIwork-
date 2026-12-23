import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildRound,reviewRound,reviewShelf,stageRepoPatch,nextRole} from "../scripts/catalogue-role-factory.ts";
test("role factory builds distinct code, preserves exact previous evidence, then reports no new implementation",async()=>{
 const root=await mkdtemp(join(tmpdir(),"catalogue-round-test-"));const seed=join(root,"seed"),a=join(root,"a"),b=join(root,"b"),c=join(root,"c"),d=join(root,"d"),e=join(root,"e");
 try{await mkdir(seed);const first=await buildRound(seed,a);assert.equal(first.newRole,"phase-planner");assert.deepEqual(first.planning.output.selected,["phase-planner"]);assert.equal(first.planning.worker,"resource-planner");assert.equal((await reviewRound(seed,a)).verified.length,1);
 assert.equal((await buildRound(a,b)).newRole,"resource-planner");assert.equal((await reviewRound(a,b)).verified.length,2);
 assert.equal((await buildRound(b,c)).newRole,"risk-planner");assert.equal((await reviewRound(b,c)).verified.length,3);
 assert.equal((await buildRound(c,d)).newRole,"consistency-checker");assert.equal((await reviewRound(c,d)).verified.length,4);
 assert.equal((await buildRound(d,e)).state,"no-new-implementation");const last=await reviewRound(d,e);assert.equal(last.newRole,null);assert.deepEqual(last.planning.output.selected,[]);assert.equal(last.queue.length,56);assert.ok(last.queue.some(r=>r.state==="held"));
 assert.deepEqual(await readFile(join(b,"resource-planner","certificate.json")),await readFile(join(c,"resource-planner","certificate.json")));
 await writeFile(join(c,"resource-planner","worker.ts"),"throw new Error('drift');");await assert.rejects(reviewRound(b,c),/source drift/);await assert.rejects(buildRound(c,join(root,"f")),/source drift/);
 }finally{await rm(root,{recursive:true,force:true});}
});
test("checked-in candidate proof matches reviewed recipe and separate fixture",async()=>{assert.deepEqual((await reviewShelf("evidence/catalogue-role-factory")).map(r=>r.role),["consistency-checker","resource-planner","risk-planner"]);});

test("the verified resource planner selects exactly one queued role; staging produces only missing repo files",async()=>{
 const root=await mkdtemp(join(tmpdir(),"catalogue-stage-test-")),seed=join(root,"seed"),a=join(root,"a"),stage=join(root,"stage");
 try{await mkdir(seed);assert.equal(await nextRole([]),"phase-planner");assert.equal(await nextRole(["phase-planner","resource-planner"]),"risk-planner");await buildRound(seed,a);await reviewRound(seed,a);const result=await stageRepoPatch(a,seed,stage);assert.deepEqual(result.roles,["phase-planner"]);assert.equal(result.commit,null);const patch=await readFile(join(stage,"candidate.patch"),"utf8");assert.equal((patch.match(/^diff --git/gm)??[]).length,5);assert.match(patch,/worker.ts/);assert.match(patch,/certificate.json/);
 const empty=await stageRepoPatch(a,a,join(root,"none"));assert.equal(empty.state,"no-untracked-candidate");
 }finally{await rm(root,{recursive:true,force:true});}
});

test("durable catalogue roles feed next higher role through actual planner and review",async()=>{
 const root=await mkdtemp(join(tmpdir(),"catalogue-next-phase-"));const seed="evidence/catalogue-role-factory",out=join(root,"out"),stage=join(root,"stage");
 try{const round=await buildRound(seed,out);assert.equal(round.newRole,"phase-planner");assert.equal(round.planning.worker,"resource-planner");assert.deepEqual(round.planning.output.selected,["phase-planner"]);const reviewed=await reviewRound(seed,out);assert.equal(reviewed.verified.length,4);assert.deepEqual((await stageRepoPatch(out,seed,stage)).roles,["phase-planner"]);}finally{await rm(root,{recursive:true,force:true});}
});
