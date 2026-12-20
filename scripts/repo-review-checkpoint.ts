/** Select state produced by this workflow on its own default branch. */
import {appendFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

const REPOSITORY="E-AI-MODEL/EAIwork-";
const WORKFLOW="repo-review.yml";
const ARTIFACT="repo-review-journal";
type RunContext={repository:string;ref:string;runNumber:number;runAttempt:number};

export function priorRun(runs:unknown,context:RunContext):number|null{
  if(context.repository.toLowerCase()!==REPOSITORY.toLowerCase()||context.ref!=="refs/heads/main"||
     !Number.isSafeInteger(context.runNumber)||context.runNumber<1||context.runAttempt!==1||
     !Array.isArray(runs)||runs.length>100)throw new Error("invalid checkpoint context");
  const eligible=runs.filter((r)=>r&&Number.isSafeInteger(r.id)&&r.id>0&&
    Number.isSafeInteger(r.run_number)&&r.run_number>0&&r.run_number<context.runNumber&&
    r.head_branch==="main"&&typeof r.head_repository?.full_name==="string"&&
    r.head_repository.full_name.toLowerCase()===REPOSITORY.toLowerCase()&&
    ["schedule","workflow_dispatch"].includes(r.event)&&r.status==="completed"&&r.conclusion==="success");
  eligible.sort((a,b)=>b.run_number-a.run_number);
  if(eligible.length)return eligible[0].id;
  if(context.runNumber===1)return null;
  throw new Error("previous successful journal checkpoint was not found");
}

export function checkpointAvailable(artifacts:unknown):boolean{
  return Array.isArray(artifacts)&&artifacts.length<=100&&artifacts.filter(x=>
    x?.name===ARTIFACT&&x.expired===false&&Number.isSafeInteger(x.id)&&x.id>0&&
    Number.isSafeInteger(x.size_in_bytes)&&x.size_in_bytes>0&&x.size_in_bytes<=8_000_000).length===1&&
    artifacts.filter(x=>x?.name===ARTIFACT).length===1;
}

async function main(){
  const token=process.env.GH_TOKEN;
  const output=process.env.GITHUB_OUTPUT;
  if(!token||!output)throw new Error("checkpoint runner is not configured");
  const context={repository:process.env.GITHUB_REPOSITORY??"",ref:process.env.GITHUB_REF??"",
    runNumber:Number(process.env.GITHUB_RUN_NUMBER),runAttempt:Number(process.env.GITHUB_RUN_ATTEMPT)};
  const get=async(path:string)=>{
    const r=await fetch("https://api.github.com/repos/"+REPOSITORY+"/actions/"+path,{
      method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{
        Authorization:"Bearer "+token,Accept:"application/vnd.github+json","User-Agent":"EAIwork-checkpoint",
      },
    });
    if(!r.ok)throw new Error("GitHub checkpoint metadata unavailable ("+r.status+")");
    return r.json();
  };
  if(context.repository.toLowerCase()!==REPOSITORY.toLowerCase()||context.ref!=="refs/heads/main"||
     context.runAttempt!==1)throw new Error("checkpoint lookup only runs on original default-branch runs");
  const {workflow_runs:runs}=await get("workflows/"+WORKFLOW+"/runs?branch=main&per_page=100");
  const run=priorRun(runs,context);
  if(run!==null){
    const {artifacts,total_count}=await get("runs/"+run+"/artifacts?name="+ARTIFACT+"&per_page=100");
    if(!Array.isArray(artifacts)||artifacts.length!==total_count||!checkpointAvailable(artifacts))
      throw new Error("previous journal artifact is missing, expired, ambiguous or too large");
  }
  appendFileSync(output,"run_id="+(run??"")+"\n");
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main();
