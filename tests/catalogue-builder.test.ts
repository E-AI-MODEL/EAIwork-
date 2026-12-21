import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildCatalogueWorker,catalogueRecipeIds} from "../packages/operations/src/catalogue-builder.ts";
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
