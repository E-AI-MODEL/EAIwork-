import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,readFile,rm,access} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {buildTextWorker} from "../packages/operations/src/source-worker-builder.ts";

const recipe={id:"text-review-prep",version:"1.0.0",steps:["normalize-space","dedupe-lines"]};

test("builder reproduces the checked-in executable candidate and can run the exact delivered bytes",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"eai-source-worker-tests-"));
  try{
    const out=join(directory,"candidate");
    const result=await buildTextWorker(recipe,out);
    assert.deepEqual(result.tests,{passed:6,total:6});
    assert.equal(result.status,"candidate-tested");
    assert.deepEqual(result.requestedPermissions,[]);
    const code=await readFile(join(out,"worker.ts"),"utf8");
    assert.equal(code,await readFile(new URL("../examples/text-review-worker/worker.ts",import.meta.url),"utf8"));
    const {certification,...manifest}=result;
    assert.equal(certification.state,"unsigned");
    assert.deepEqual(manifest,JSON.parse(await readFile(new URL("../examples/text-review-worker/manifest.json",import.meta.url),"utf8")));
    assert.equal(await readFile(join(out,"contract.json"),"utf8"),await readFile(new URL("../examples/text-review-worker/contract.json",import.meta.url),"utf8"));
    assert.equal(result.sourceSha256,createHash("sha256").update(code).digest("hex"));
    const worker=await import(pathToFileURL(join(out,"worker.ts")).href);
    assert.deepEqual(worker.run({text:"  Cijfers   per klas\r\nCijfers per klas\r\nLeerlingen"}),{
      text:"Cijfers per klas\nLeerlingen",words:4,lines:2,characters:27,
    });
    await assert.rejects(buildTextWorker(recipe,out),/EEXIST/);
    assert.equal(await readFile(join(out,"worker.ts"),"utf8"),code);
  }finally{await rm(directory,{force:true,recursive:true})}
});

test("builder supports both reviewed orders and single steps, and does not widen permissions",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"eai-source-worker-tests-"));
  try{
    const variants=[["normalize-space"],["dedupe-lines"],["dedupe-lines","normalize-space"],recipe.steps];
    const variantsBuilt=[];
    for(const [i,steps] of variants.entries()){
      variantsBuilt.push(await buildTextWorker({...recipe,steps},join(directory,String(i))));
    }
    assert.equal(new Set(variantsBuilt.map(r=>r.sourceSha256)).size,4);
    assert.ok(variantsBuilt.every(r=>r.tests.passed===6&&r.requestedPermissions.length===0));
  }finally{await rm(directory,{force:true,recursive:true})}
});

test("unrecognized operations, code fields, sparse steps and duplicate steps cannot yield emitted source",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"eai-source-worker-tests-"));
  try{
    const out=join(directory,"candidate");
    for(const bad of [
      {...recipe,steps:["network-fetch"]},{...recipe,code:"return 'no'"},
      {...recipe,steps:["dedupe-lines","dedupe-lines"]},{...recipe,steps:Array(1)},
      {...recipe,id:"../../target"},{...recipe,version:"next"},
    ]){
      await assert.rejects(buildTextWorker(bad,out),/recipe|expected/);
      await assert.rejects(access(out),/ENOENT/);
    }
  }finally{await rm(directory,{force:true,recursive:true})}
});
