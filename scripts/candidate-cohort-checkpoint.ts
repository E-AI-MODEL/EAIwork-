/** Select only completed production cohorts; PR runs cannot advance the scheduled factory. */
import {appendFileSync,readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {BATCH_COHORTS} from "../packages/operations/src/candidate-batch.ts";

const OWNER_REPO="E-AI-MODEL/EAIwork-";
const ARTIFACT="candidate-cohort-progress";
export function previousScheduledRun(runs:unknown,runNumber:number, total:number):number|null{
  if(!Array.isArray(runs)||runs.length>100||!Number.isSafeInteger(runNumber)||runNumber<1||
    !Number.isSafeInteger(total)||total<runs.length)throw new Error("invalid candidate history");
  const eligible=runs.filter(r=>r&&Number.isSafeInteger(r.id)&&r.id>0&&Number.isSafeInteger(r.run_number)&&
    r.run_number>0&&r.run_number<runNumber&&r.event==="schedule"&&r.head_branch==="main"&&
    r.head_repository?.full_name===OWNER_REPO&&r.status==="completed"&&r.conclusion==="success");
  eligible.sort((a,b)=>b.run_number-a.run_number);
  if(!eligible.length&&total>runs.length)throw new Error("candidate history is incomplete");
  return eligible[0]?.id??null;
}
export function readyProgress(x:unknown):number[]{
  if(!x||typeof x!=="object"||Object.keys(x).sort().join(",")!=="completed,version")throw new Error("invalid cohort progress");
  const p=x as {version:number;completed:number[]};
  if(p.version!==1||!Array.isArray(p.completed)||p.completed.length>BATCH_COHORTS||
    [...p.completed].some((n,i)=>n!==i))throw new Error("invalid cohort sequence");
  return [...p.completed];
}
export function nextCohort(p:unknown):number|null{
  const verified=readyProgress(p);
  return verified.length===BATCH_COHORTS?null:verified.length;
}
export function advanceCohort(p:unknown,result:{cohort:number;checked:number;admitted:number}){
  const n=nextCohort(p);
  if(n===null||result.cohort!==n||result.checked!==100||result.admitted!==0)
    throw new Error("the next cohort did not pass independent review");
  return {version:1,completed:[...readyProgress(p),n]};
}

async function main(){
  const [mode,path,result,outFile]=process.argv.slice(2);
  if(mode==="advance"){
    const p=JSON.parse(readFileSync(path,"utf8"));
    const checked=JSON.parse(readFileSync(result,"utf8"));
    writeFileSync(outFile,JSON.stringify(advanceCohort(p,checked),null,2)+"\n",{flag:"wx",mode:0o600});
    return;
  }
  if(mode==="next"){
    const p=JSON.parse(readFileSync(path,"utf8"));
    const n=nextCohort(p);
    appendFileSync(process.env.GITHUB_OUTPUT!,"cohort="+(n??"complete")+"\nprogress="+JSON.stringify(p)+"\n");return;
  }
  if(mode!=="lookup"||process.env.GITHUB_REPOSITORY!==OWNER_REPO||
    process.env.GITHUB_REF!=="refs/heads/main"||process.env.GITHUB_EVENT_NAME!=="schedule"||process.env.GITHUB_RUN_ATTEMPT!=="1"||
    !process.env.GH_TOKEN||!process.env.GITHUB_OUTPUT)throw new Error("lookup is main/schedule only");
  const get=async(path:string)=>{
    const response=await fetch("https://api.github.com/repos/"+OWNER_REPO+"/actions/"+path,{
      method:"GET",redirect:"error",signal:AbortSignal.timeout(12000),
      headers:{Authorization:"Bearer "+process.env.GH_TOKEN,Accept:"application/vnd.github+json","User-Agent":"EAIwork-candidate-checkpoint"},
    });
    if(!response.ok)throw new Error("candidate checkpoint metadata unavailable ("+response.status+")");
    return response.json();
  };
  const page=await get("workflows/candidate-factory.yml/runs?branch=main&event=schedule&per_page=100");
  const run=previousScheduledRun(page.workflow_runs,Number(process.env.GITHUB_RUN_NUMBER),page.total_count);
  if(run!==null){
    const data=await get("runs/"+run+"/artifacts?name="+ARTIFACT+"&per_page=100");
    if(data.total_count!==1||!Array.isArray(data.artifacts)||data.artifacts.length!==1||
       data.artifacts[0]?.name!==ARTIFACT||data.artifacts[0]?.expired!==false||
       !Number.isSafeInteger(data.artifacts[0]?.size_in_bytes)||data.artifacts[0]?.size_in_bytes<1||data.artifacts[0]?.size_in_bytes>32768)
      throw new Error("previous candidate progress missing or expired; refusing to restart the sequence");
  }
  appendFileSync(process.env.GITHUB_OUTPUT,"run_id="+(run??"")+"\n");
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main();
