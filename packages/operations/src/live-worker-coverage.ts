import {createPublicKey,verify,type KeyObject} from "node:crypto";
import {lstat,readFile} from "node:fs/promises";
import {join} from "node:path";
import {BUILTINS} from "./pure-text.ts";
import {verifyWorkerBundle,type Subject} from "./worker-certificate.ts";

type Route={runtime:string;workerId:string};
const finiteRoutes:readonly Route[]=[
  ...[...Object.keys(BUILTINS),"text-inspector","repo-search"].map(workerId=>({runtime:"node",workerId})),
  ...[...Object.keys(BUILTINS),"text-inspector"].map(workerId=>({runtime:"remote-text",workerId})),
  {runtime:"node",workerId:"local-ollama-planner"},
  {runtime:"node",workerId:"local-ollama-replanner"},
  {runtime:"node",workerId:"local-code-worker"},
  {runtime:"cloudflare",workerId:"text-inspector"},
  {runtime:"cloudflare",workerId:"csv-dashboard-renderer"},
  {runtime:"project-engine",workerId:"inventory"},
  {runtime:"project-engine",workerId:"syntax"},
  {runtime:"project-engine",workerId:"report"},
  {runtime:"github-review",workerId:"ci-triage"},
  {runtime:"github-review",workerId:"ci-job-brief"},
];
const unboundRoutes:readonly (Route & {reason:string})[]=[
  {runtime:"node-model",workerId:"atom-capsule-runtime",reason:"The deployed pack and model adapters must be inventoried separately."},
];
const slug=/^[a-z][a-z0-9._-]{1,79}$/;
const sha=/^[a-f0-9]{40}$/;
const digest=/^[a-f0-9]{64}$/;
export function liveWorkerInventory(){
  return {finite:finiteRoutes.map(r=>({...r})),unbound:structuredClone(unboundRoutes)};
}

export type LiveWorkerReceipt={
  kind:"eaiwork-live-worker-receipt-v1";runtime:string;workerId:string;workerVersion:string;
  commit:string;sourceSha256:string;contractSha256:string;environment:"hosted-staging"|"production";
  deploymentId:string;observedAt:string;outcome:"passed";
};

/** Fixed canonical field order. The independent host signs these bytes. */
export function liveReceiptBytes(r:LiveWorkerReceipt){
  return Buffer.from(JSON.stringify({
    kind:r.kind,runtime:r.runtime,workerId:r.workerId,workerVersion:r.workerVersion,
    commit:r.commit,sourceSha256:r.sourceSha256,contractSha256:r.contractSha256,
    environment:r.environment,deploymentId:r.deploymentId,observedAt:r.observedAt,outcome:r.outcome,
  }),"utf8");
}

function receiptMatches(raw:unknown,expected:Route,subject:Subject,commit:string,key:KeyObject,now:number){
  if(!raw||typeof raw!=="object"||Object.keys(raw).length!==2)return false;
  const {receipt:r,signature}=raw as {receipt:LiveWorkerReceipt;signature:string};
  if(!r||typeof r!=="object"||Object.keys(r).length!==11||
     typeof signature!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(signature)||
     r.kind!=="eaiwork-live-worker-receipt-v1"||r.runtime!==expected.runtime||r.workerId!==expected.workerId||
     r.workerVersion!==subject.version||r.commit!==commit||r.sourceSha256!==subject.sourceSha256||
     r.contractSha256!==subject.contractSha256||!digest.test(r.sourceSha256)||
     !["hosted-staging","production"].includes(r.environment)||
     typeof r.deploymentId!=="string"||!/^[A-Za-z0-9._:-]{3,160}$/.test(r.deploymentId)||r.outcome!=="passed"||
     typeof r.observedAt!=="string")return false;
  const t=Date.parse(r.observedAt);
  if(!Number.isFinite(t)||new Date(t).toISOString()!==r.observedAt||t>now||now-t>86400000)return false;
  return verify(null,liveReceiptBytes(r),key,Buffer.from(signature,"base64"));
}

export async function inspectLiveWorkerCoverage(options:{
  commit:string;bundlesDir:string;issuer:string;workerPublicKey:KeyObject;hostPublicKey:KeyObject;now?:number;
}){
  if(!sha.test(options.commit)||!slug.test(options.issuer))throw new Error("expected an exact commit and trusted issuer ID");
  if(options.hostPublicKey.type!=="public"||options.workerPublicKey.type!=="public"||
     options.hostPublicKey.asymmetricKeyType!=="ed25519"||options.workerPublicKey.asymmetricKeyType!=="ed25519"||
     options.hostPublicKey.export({format:"der",type:"spki"}).equals(options.workerPublicKey.export({format:"der",type:"spki"})))
    throw new Error("separate trusted Ed25519 public keys required for build and live observations");
  const now=options.now??Date.now();
  const routes=[];
  for(const route of finiteRoutes){
    const dir=join(options.bundlesDir,route.runtime,route.workerId);
    let status:"missing-bundle"|"invalid-worker-certificate"|"missing-live-receipt"|"invalid-live-receipt"|"verified";
    let exists=false;
    try{exists=(await lstat(dir)).isDirectory()}catch{}
    if(!exists)status="missing-bundle";
    else{
      let subject:Subject|undefined;
      try{subject=await verifyWorkerBundle(dir,options.issuer,options.workerPublicKey)}catch{}
      if(!subject||subject.workerId!==route.workerId)status="invalid-worker-certificate";
      else{
        let text:string|undefined;
        try{
          const path=join(dir,"live-receipt.json");
          const stat=await lstat(path);
          if(stat.isFile()&&stat.size<=16384)text=await readFile(path,"utf8");
        }catch{}
        if(text===undefined)status="missing-live-receipt";
        else{
          try{status=receiptMatches(JSON.parse(text),route,subject,options.commit,options.hostPublicKey,now)?"verified":"invalid-live-receipt"}
          catch{status="invalid-live-receipt"}
        }
      }
    }
    routes.push({...route,status});
  }
  return {commit:options.commit,routes,unbound:structuredClone(unboundRoutes),
    verified:routes.filter(r=>r.status==="verified").length,
    mergeReady:routes.every(r=>r.status==="verified")&&unboundRoutes.length===0};
}

export const loadTrustedLiveKey=(pem:Buffer|string)=>createPublicKey(pem);
