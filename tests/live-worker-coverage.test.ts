import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {mkdir,mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildTextWorker} from "../packages/operations/src/source-worker-builder.ts";
import {inspectLiveWorkerCoverage,liveReceiptBytes,liveWorkerInventory,type LiveWorkerReceipt} from "../packages/operations/src/live-worker-coverage.ts";

test("local and cloud instances of a similarly named worker require separate coverage",()=>{
  const {finite,unbound}=liveWorkerInventory();
  assert.ok(finite.some(r=>r.runtime==="node"&&r.workerId==="text-inspector"));
  assert.ok(finite.some(r=>r.runtime==="cloudflare"&&r.workerId==="text-inspector"));
  assert.ok(finite.some(r=>r.runtime==="github-review"&&r.workerId==="ci-job-brief"));
  assert.ok(unbound.some(r=>r.runtime==="node-model"));
});

test("exact independently signed live evidence verifies one route without opening the whole fleet",async()=>{
  const root=await mkdtemp(join(tmpdir(),"eai-live-worker-evidence-"));
  const worker=generateKeyPairSync("ed25519"),host=generateKeyPairSync("ed25519");
  const commit="a".repeat(40), now=Date.parse("2026-12-20T23:00:00.000Z");
  const options={commit,bundlesDir:root,issuer:"test-issuer",workerPublicKey:worker.publicKey,hostPublicKey:host.publicKey,now};
  const onlyRoute=(r:Awaited<ReturnType<typeof inspectLiveWorkerCoverage>>)=>r.routes.find(x=>x.runtime==="node"&&x.workerId==="text-normalize");
  try{
    const first=await inspectLiveWorkerCoverage(options);
    assert.equal(first.verified,0);assert.equal(first.mergeReady,false);
    await mkdir(join(root,"node"));const dir=join(root,"node","text-normalize");
    const result=await buildTextWorker({id:"text-normalize",version:"1.0.0",steps:["normalize-space"]},dir,{id:"test-issuer",...worker});
    assert.equal(onlyRoute(await inspectLiveWorkerCoverage(options))?.status,"missing-live-receipt");
    const r:LiveWorkerReceipt={kind:"eaiwork-live-worker-receipt-v1",runtime:"node",workerId:"text-normalize",
      workerVersion:"1.0.0",commit,sourceSha256:result.certification.subject.sourceSha256,
      contractSha256:result.certification.subject.contractSha256,environment:"hosted-staging",deploymentId:"fixture-deploy",
      observedAt:new Date(now-3000).toISOString(),outcome:"passed"};
    const write=async(receipt:LiveWorkerReceipt,key=host.privateKey)=>writeFile(join(dir,"live-receipt.json"),
      JSON.stringify({receipt,signature:sign(null,liveReceiptBytes(receipt),key).toString("base64")}));
    await write(r,worker.privateKey);
    assert.equal(onlyRoute(await inspectLiveWorkerCoverage(options))?.status,"invalid-live-receipt");
    await write(r);
    const good=await inspectLiveWorkerCoverage(options);
    assert.equal(good.verified,1);assert.equal(good.mergeReady,false);
    assert.equal(onlyRoute(await inspectLiveWorkerCoverage({...options,commit:"b".repeat(40)}))?.status,"invalid-live-receipt");
    assert.equal(onlyRoute(await inspectLiveWorkerCoverage({...options,now:now+86400000}))?.status,"invalid-live-receipt");
    await assert.rejects(inspectLiveWorkerCoverage({...options,hostPublicKey:worker.publicKey}),/separate trusted/);
  }finally{await rm(root,{force:true,recursive:true})}
});
