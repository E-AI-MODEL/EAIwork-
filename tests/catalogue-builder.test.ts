import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildCatalogueWorker,catalogueRecipeIds,reconcileCatalogueWorkers} from "../packages/operations/src/catalogue-builder.ts";
import {verifyWorkerBundle} from "../packages/operations/src/worker-certificate.ts";
import {workerDirectory} from "../packages/operations/src/repo-intake.ts";
import {emptyOps} from "../packages/operations/src/registry.ts";
import {builtinInventory} from "../packages/operations/src/execution.ts";
import {WORKER_BLUEPRINTS} from "../packages/operations/src/catalog.ts";

test("the planner covers every catalogue role without granting permission or pretending it is built",()=>{
  const results=workerDirectory(emptyOps(),builtinInventory()).designs;
  assert.equal(results.length,WORKER_BLUEPRINTS.length);
  assert.deepEqual(results.filter(x=>x.plan.decision==="build-reviewed-recipe").map(x=>x.id).sort(),catalogueRecipeIds().sort());
  assert.equal(results.find(x=>x.id==="knowledge-search")?.plan.decision,"wait-no-reviewed-recipe");
  assert.equal(results.find(x=>x.id==="mission-planner")?.plan.decision,"wait-no-task-adapter");
  assert.ok(!results.some(x=>x.plan.decision==="use-registered"));
});

test("each approved recipe emits executable exact bytes with a verifiable candidate certificate, but no rights",async()=>{
  const root=await mkdtemp(join(tmpdir(),"eai-catalogue-test-"));
  const issuer={id:"catalogue-fixtures",...generateKeyPairSync("ed25519")};
  try{
    for(const role of catalogueRecipeIds()){
      const target=join(root,role);
      const built=await buildCatalogueWorker(role,target,issuer);
      assert.equal(built.status,"candidate-tested");
      assert.deepEqual(built.tests,{passed:4,total:4});
      const subject=await verifyWorkerBundle(target,issuer.id,issuer.publicKey);
      assert.equal(subject.workerId,role);
      const contract=JSON.parse(await readFile(join(target,"contract.json"),"utf8"));
      assert.deepEqual(contract.requestedPermissions,[]);
      await assert.rejects(buildCatalogueWorker(role,target,issuer),/already exists/);
    }
    await assert.rejects(buildCatalogueWorker("unknown",join(root,"missing"),issuer),/no reviewed recipe/);
  }finally{await rm(root,{recursive:true,force:true});}
});

test("recovery rebuilds a missing package, retains healthy work and remembers drift without activating anything",async()=>{
  const root=await mkdtemp(join(tmpdir(),"eai-catalogue-recovery-"));
  const issuer={id:"catalogue-recovery",...generateKeyPairSync("ed25519")};
  const first=join(root,"first"),second=join(root,"second"),third=join(root,"third");
  try{
    const a=await reconcileCatalogueWorkers(join(root,"missing"),first,issuer);
    assert.equal(a.rows.filter(x=>x.status==="built").length,4);
    assert.equal(a.rows.find(x=>x.role==="delivery-check")?.status,"queued");
    await rm(join(first,"source-deduplicator"),{recursive:true});
    await writeFile(join(first,"statistics-analyzer","worker.ts"),"throw new Error('drift');");
    const b=await reconcileCatalogueWorkers(first,second,issuer);
    assert.deepEqual(b.rows.filter(x=>!["source-versioner","delivery-check"].includes(x.role)).map(x=>[x.role,x.status]),[
      ["dependency-mapper","verified"],["source-deduplicator","built"],["statistics-analyzer","held"],
    ]);
    assert.equal(b.rows.find(x=>x.role==="delivery-check")?.status,"built");
    assert.equal(b.activations,0);
    assert.match(await readFile(join(first,"statistics-analyzer","worker.ts"),"utf8"),/drift/);
    await assert.rejects(readFile(join(second,"statistics-analyzer","worker.ts")),/ENOENT/);
    const c=await reconcileCatalogueWorkers(second,third,issuer);
    assert.equal(c.rows.find(x=>x.role==="statistics-analyzer")?.reason,"previous-hold");
    assert.equal(c.rows.find(x=>x.role==="source-deduplicator")?.status,"verified");
  }finally{await rm(root,{recursive:true,force:true});}
});

test("independent reviewer accepts exact packages with public key only and rejects altered test claims",async()=>{
  const {reviewCatalogueCheckpoint}=await import("../packages/operations/src/catalogue-reviewer.ts");
  const root=await mkdtemp(join(tmpdir(),"eai-independent-catalogue-"));
  const path=join(root,"checkpoint");
  const issuer={id:"independent-catalogue",...generateKeyPairSync("ed25519")};
  try{
    await reconcileCatalogueWorkers(join(root,"missing"),path,issuer);
    const review=await reviewCatalogueCheckpoint(path,issuer.id,issuer.publicKey);
    assert.equal(review.activations,0);
    assert.equal(review.rows.filter(r=>r.status==="independently-checked"&&r.checks===2).length,4);
    assert.equal(review.rows.find(r=>r.role==="delivery-check")?.status,"queued");
    const file=join(path,"statistics-analyzer","manifest.json");
    const claimed=JSON.parse(await readFile(file,"utf8"));
    claimed.tests.passed+=1;
    await writeFile(file,JSON.stringify(claimed));
    await assert.rejects(reviewCatalogueCheckpoint(path,issuer.id,issuer.publicKey),/manifest differs/);
  }finally{await rm(root,{recursive:true,force:true});}
});
