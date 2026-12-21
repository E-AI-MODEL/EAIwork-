import type {WorkerContract} from "./registry.ts";
import {CI_SOURCE_CANDIDATE} from "./intake-record.ts";

/** Explicitly admitted bytes for one local, deterministic adapter. */
export const CI_WORKER_POLICY={
  id:"ci-job-brief-local-v1",
  sourceSha256:"0efa3b5620c2da4c0d002d6bebfdf7c8b4f1970c60b0be3e441abd596fbdc4d6",
  actor:"check:ci-worker-policy",
} as const;
export const CI_WORKER_EVIDENCE=CI_WORKER_POLICY.id+":"+CI_WORKER_POLICY.sourceSha256;

export function ciWorkerContract():WorkerContract{
  return {
    id:CI_SOURCE_CANDIDATE.id,version:CI_SOURCE_CANDIDATE.version,
    name:"CI-jobbrief",specialization:"Maak een werkbrief uit geverifieerde mislukte CI-jobs; stel geen oorzaak vast.",
    taskKinds:["ci-job-brief"],
    inputSchema:{type:"object",required:["finding","jobIds"],additionalProperties:false,properties:{
      finding:{type:"object",required:["repository","workflow","commit","runId","kind"],additionalProperties:false,
        properties:{repository:{type:"string"},workflow:{type:"string"},commit:{type:"string",pattern:"^[a-f0-9]{40}$"},
          runId:{type:"integer",minimum:1},kind:{const:"ci-report"}}},
      jobIds:{type:"array",minItems:1,maxItems:100,uniqueItems:true,items:{type:"integer",minimum:1}},
    }},
    outputSchema:{type:"object",required:["repository","workflow","commit","runId","jobs","status"],additionalProperties:false,
      properties:{repository:{type:"string"},workflow:{type:"string"},commit:{type:"string"},
        runId:{type:"integer"},jobs:{type:"array",items:{type:"object",required:["id","url"],additionalProperties:false,
          properties:{id:{type:"integer"},url:{type:"string"}}}},status:{const:"needs-investigation"}}},
    tools:[],requestedPermissions:[],modelPolicy:{preferred:"deterministic"},
    testSuite:CI_SOURCE_CANDIDATE.suite,stopConditions:["missing-ci-evidence","source-drift","contract-drift","fixture-failed"],
  };
}

export const isCiWorkerContract=(c:unknown):c is WorkerContract=>
  JSON.stringify(c)===JSON.stringify(ciWorkerContract());
