import {randomUUID} from "node:crypto";
import {collectRepoIntake,type RepoIntakeConfig} from "./repo-intake.ts";
import type {OpsStore} from "./store.ts";
import type {RuntimeInventory} from "./selector.ts";
import {CI_TRIAGE_VERSION,type RepoIntakeFinding} from "./intake-record.ts";

/** Reads only structured job status, never job names, steps, logs or instructions. */
async function failedJobs(finding:RepoIntakeFinding,options:{token?:string;read?:typeof fetch}){
  const read=options.read??fetch;
  try{
    const response=await read("https://api.github.com/repos/"+finding.repository+
      "/actions/runs/"+finding.runId+"/jobs?filter=latest&per_page=100",{
      method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{
        Accept:"application/vnd.github+json","User-Agent":"EAIwork-intake",
        ...(options.token?{Authorization:"Bearer "+options.token}:{}),
      },
    });
    if(!response.ok)return null;
    const {jobs,total_count}=await response.json();
    if(!Array.isArray(jobs)||jobs.length!==total_count||jobs.length<1||jobs.length>100||
      jobs.some(j=>!j||!Number.isSafeInteger(j.id)||j.id<1||j.run_id!==finding.runId||
        j.head_sha!==finding.commit||j.status!=="completed"||typeof j.conclusion!=="string")||
      new Set(jobs.map(j=>j.id)).size!==jobs.length)return null;
    const ids=jobs.filter(j=>j.conclusion==="failure").map(j=>j.id as number);
    return ids.length?ids.sort((a,b)=>a-b):null;
  }catch{return null}
}

function report(finding:RepoIntakeFinding,jobIds:number[]) {
  return {
    workerId:"ci-triage",workerVersion:CI_TRIAGE_VERSION,finding,
    failedJobs:jobIds.map(id=>({id,url:"https://github.com/"+finding.repository+
      "/actions/runs/"+finding.runId+"/job/"+id})),
    outcome:"needs-investigation" as const,
    work:"Onderzoek de gemarkeerde mislukte CI-jobs op deze commit. De oorzaak is nog niet vastgesteld.",
  };
}

export async function reviewRepositories(store:OpsStore,config:RepoIntakeConfig,options:{
 token?:string;read?:typeof fetch;inventory:RuntimeInventory;
}) {
  const intake=await collectRepoIntake(store,config,options);
  const completed=store.snapshot().history.flatMap(e=>e.event.type==="intake.triaged"?[e.event]:[]);
  const current:ReturnType<typeof report>[]=[];
  const reviewed:ReturnType<typeof report>[]=[];
  const awaitingJobEvidence:RepoIntakeFinding[]=[];
  for(const entry of intake.checked){
    if(!entry.finding)continue;
    const finding=entry.finding;
    const prior=completed.find(({finding:f})=>f.repository.toLowerCase()===finding.repository.toLowerCase()&&
      f.workflow===finding.workflow&&f.runId===finding.runId&&f.commit===finding.commit);
    if(prior){current.push(report(finding,prior.jobIds));continue;}
    const jobIds=await failedJobs(finding,options);
    if(!jobIds){awaitingJobEvidence.push(finding);continue}
    const result=report(finding,jobIds);
    store.append({id:"ops-"+randomUUID(),at:new Date().toISOString(),
      actor:{kind:"check",id:"check:ci-triage"},event:{
        type:"intake.triaged",finding,workerVersion:CI_TRIAGE_VERSION,outcome:result.outcome,jobIds,
      }});
    current.push(result);reviewed.push(result);
  }
  return {checked:intake.checked,reviewed,current,awaitingJobEvidence};
}
