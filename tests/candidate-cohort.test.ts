import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildCandidateBatch,reviewCandidateBatch} from "../packages/operations/src/candidate-batch.ts";
import {advanceCohort,nextCohort,previousScheduledRun} from "../scripts/candidate-cohort-checkpoint.ts";

test("only verified scheduled history advances, never a fork, failed run or a pull request",()=>{
  const base={event:"schedule",status:"completed",conclusion:"success",head_branch:"main",head_repository:{full_name:"E-AI-MODEL/EAIwork-"}};
  const rows=[{...base,id:12,run_number:12},{...base,id:13,run_number:13,event:"pull_request"},
    {...base,id:14,run_number:14,conclusion:"failure"},{...base,id:15,run_number:15,head_repository:{full_name:"Other/Fork"}}];
  assert.equal(previousScheduledRun(rows,16,rows.length),12);
  assert.throws(()=>previousScheduledRun([],16,100),/incomplete/);
  assert.equal(nextCohort({version:1,completed:[]}),0);
  assert.equal(nextCohort({version:1,completed:[0]}),1);
  assert.equal(nextCohort({version:1,completed:[0,1]}),null);
  assert.throws(()=>advanceCohort({version:1,completed:[0]},{cohort:0,checked:100,admitted:0}),/did not pass/);
  assert.throws(()=>advanceCohort({version:1,completed:[0]},{cohort:1,checked:99,admitted:0}),/did not pass/);
});

test("after a verified first cohort the repository builds and checks a different hundred",async()=>{
  const root=await mkdtemp(join(tmpdir(),"eai-cohort-test-"));
  const issuer={id:"cohort-test",...generateKeyPairSync("ed25519")};
  try{
    const previous={version:1,completed:[0]};
    const n=nextCohort(previous);
    assert.equal(n,1);
    const out=join(root,"batch");
    await buildCandidateBatch(out,issuer,n!);
    const index=JSON.parse(await readFile(join(out,"index.json"),"utf8"));
    assert.equal(index.cohort,1);
    assert.ok(index.candidates.some((x:{id:string})=>x.id==="batch-common-values-1"));
    assert.ok(!index.candidates.some((x:{id:string})=>x.id==="batch-first-1"));
    const families=new Set(index.candidates.map((x:{id:string})=>x.id.replace(/-\d+$/,"")));
    assert.equal(families.size,10);
    const checked=await reviewCandidateBatch(out,issuer.id,issuer.publicKey.export({type:"spki",format:"pem"}).toString(),n!);
    assert.deepEqual(advanceCohort(previous,checked),{version:1,completed:[0,1]});
  }finally{await rm(root,{recursive:true,force:true});}
});
