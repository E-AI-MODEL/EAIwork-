import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildTextWorker} from "../packages/operations/src/source-worker-builder.ts";
import {verifyWorkerBundle,workerIssuerFromEnvironment} from "../packages/operations/src/worker-certificate.ts";

test("exact generated worker contract and source verify with the configured issuer only",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"eai-worker-certificate-"));
  const out=join(directory,"bundle");
  try{
    const good=generateKeyPairSync("ed25519");
    const wrong=generateKeyPairSync("ed25519");
    const recipe={id:"test-worker",version:"1.0.0",steps:["normalize-space"]};
    const result=await buildTextWorker(recipe,out,{id:"test-issuer",...good});
    assert.equal(result.certification.state,"signed");
    assert.equal((await verifyWorkerBundle(out,"test-issuer",good.publicKey)).workerId,"test-worker");
    await assert.rejects(verifyWorkerBundle(out,"wrong-issuer",good.publicKey),/does not match/);
    await assert.rejects(verifyWorkerBundle(out,"test-issuer",wrong.publicKey),/does not match/);
    const contractFile=join(out,"contract.json");
    const contract=JSON.parse(await readFile(contractFile,"utf8"));
    await writeFile(contractFile,JSON.stringify({...contract,requestedPermissions:["write:repo"]}));
    await assert.rejects(verifyWorkerBundle(out,"test-issuer",good.publicKey),/does not match/);
    await writeFile(contractFile,JSON.stringify(contract));
    const sourceFile=join(out,"worker.ts");
    await writeFile(sourceFile,(await readFile(sourceFile,"utf8"))+"\n// Changed after tests.");
    await assert.rejects(verifyWorkerBundle(out,"test-issuer",good.publicKey),/matching code/);
  }finally{await rm(directory,{force:true,recursive:true})}
});

test("requiring certificates without an issuer fails rather than falling back",async()=>{
  assert.equal(await workerIssuerFromEnvironment({}),undefined);
  await assert.rejects(workerIssuerFromEnvironment({EAI_REQUIRE_WORKER_CERTIFICATE:"1"}),/both worker key paths/);
  await assert.rejects(workerIssuerFromEnvironment({EAI_REQUIRE_WORKER_CERTIFICATE:"maybe"}),/invalid/);
});
