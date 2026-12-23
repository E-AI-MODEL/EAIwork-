import {appendFileSync} from "node:fs";
import {previousScheduledRun} from "./candidate-cohort-checkpoint.ts";
const repo="E-AI-MODEL/EAIwork-";
if(process.env.GITHUB_REPOSITORY!==repo||process.env.GITHUB_REF!=="refs/heads/main"||process.env.GITHUB_EVENT_NAME!=="schedule"||process.env.GITHUB_RUN_ATTEMPT!=="1"||!process.env.GH_TOKEN||!process.env.GITHUB_OUTPUT)throw new Error("lookup is main/schedule only");
const get=async(path:string)=>{const response=await fetch("https://api.github.com/repos/"+repo+"/actions/"+path,{method:"GET",redirect:"error",signal:AbortSignal.timeout(12000),headers:{Authorization:"Bearer "+process.env.GH_TOKEN,Accept:"application/vnd.github+json","User-Agent":"EAIwork-catalogue-shelf"}});if(!response.ok)throw new Error("catalogue shelf lookup failed");return response.json();};
const page=await get("workflows/catalogue-role-factory.yml/runs?branch=main&event=schedule&per_page=100");
const run=previousScheduledRun(page.workflow_runs,Number(process.env.GITHUB_RUN_NUMBER),page.total_count);
if(run!==null){const result=await get("runs/"+run+"/artifacts?name=verified-catalogue-role-shelf&per_page=100");if(result.total_count!==1||result.artifacts?.length!==1||result.artifacts[0].name!=="verified-catalogue-role-shelf"||result.artifacts[0].expired!==false||!Number.isSafeInteger(result.artifacts[0].size_in_bytes)||result.artifacts[0].size_in_bytes<1||result.artifacts[0].size_in_bytes>5000000)throw new Error("verified shelf missing or expired; do not silently rebuild");}
appendFileSync(process.env.GITHUB_OUTPUT,"run_id="+(run??"")+"\n");
