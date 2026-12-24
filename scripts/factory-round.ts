/**
 * plan DATA PREVIOUS OUT [CHANGES] | check DATA PREVIOUS BUILDS OUT
 * Reads the worker branch and build artifacts as data. Writes results to OUT, never to Git.
 */
import {execFileSync} from "node:child_process";
import {appendFileSync} from "node:fs";
import {mkdir,readdir,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {loadBundles,loadLedger} from "../packages/operations/src/autonomy-round.ts";
import {readLedger} from "../packages/operations/src/autonomy-ledger.ts";
import {bundleHash,readBundles,type Bundle} from "../packages/operations/src/factory-execution.ts";
import {readRegular} from "../packages/operations/src/regular-file.ts";
import {loadFactoryWorkers} from "../packages/operations/src/factory-workers.ts";
import {routeChanges,type Change} from "../packages/operations/src/factory-changes.ts";
import {checkRound,gapAssignments,planRound,type Observed} from "../packages/operations/src/factory-round.ts";

const [mode,data,previous,third,fourth]=process.argv.slice(2),env=process.env,root=fileURLToPath(new URL("..",import.meta.url));
const out=mode==="plan"?third:fourth;
if(!["plan","check"].includes(mode)||!data||!previous||!out)throw new Error("usage: factory-round.ts plan DATA PREVIOUS OUT | check DATA PREVIOUS BUILDS OUT");
const run=(env.GITHUB_RUN_ID??"1")+"-"+(env.GITHUB_RUN_ATTEMPT??"1"),at=new Date().toISOString(),trial=env.GITHUB_REF!=="refs/heads/main";
const list=async(dir:string)=>readdir(dir).then(x=>x.sort(),e=>{if(e.code==="ENOENT")return [];throw e;});
const small=async(path:string)=>await readRegular(path,524_288)??undefined;
async function observed(dir:string):Promise<Observed[]>{
  const found:Observed[]=[];
  for(const id of await list(dir)){
    if(!id.startsWith("autonomous-build-"))continue;
    const text=await small(join(dir,id,"summary.json"));if(!text)continue;
    const summary=JSON.parse(text),files:Record<string,string>={};
    for(const f of ["contract.json","cases.json","worker.js","build.json"]){const t=await small(join(dir,id,f));if(t!==undefined)files[f]=t;}
    let record=null;try{record=files["build.json"]?JSON.parse(files["build.json"]):null;}catch{/* The check mission reports it. */}
    found.push({role:String(summary.role),mode:String(summary.mode),summary,record,files});
  }
  return found;
}
/** Main trusts its own branch only. A trial may continue the chain of the trial before it, if that extends the stored one. */
async function history():Promise<string[]>{
  const stored=(await loadBundles(data)).texts;
  if(!trial)return stored;
  const dir=join(previous,"factory-receipts","chain"),texts:string[]=[];
  for(const n of await list(dir))texts.push((await small(join(dir,n)))!);
  return texts.length>stored.length&&stored.every((t,i)=>t.trim()===texts[i].trim())?(readBundles(texts),texts):stored;
}
const say=(title:string,value:unknown)=>{
  const line=JSON.stringify(value);console.log("::notice title="+title+"::"+line.replaceAll("%","%25"));
  if(env.GITHUB_STEP_SUMMARY)appendFileSync(env.GITHUB_STEP_SUMMARY,"## "+title+"\n```json\n"+JSON.stringify(value,null,1)+"\n```\n");
};
const used=(r:Bundle["receipts"])=>r.map(x=>x.worker+"@"+x.version+" ("+x.origin+") "+x.task+": "+x.result+(x.reason?" "+x.reason:""));

await mkdir(out,{recursive:true});
const texts=await history(),past=readBundles(texts),workers=await loadFactoryWorkers(root,data),backlog=(past.at(-1)?.decisions.backlog??[]) as any;
if(mode==="plan"){
  const seen=await observed(previous),p=await planRound({workers,ledger:readLedger(await loadLedger(data)),previous:seen,backlog,run,at});
  // Open changes have their own mission: trouble there does not stop the builds, and the other way round.
  const text=fourth?await small(fourth):undefined,changes:Change[]|null=text?JSON.parse(text):null,c=await routeChanges({changes:changes??[],workers,run,at});
  const {outputs:_c,...changeMission}=c.mission,{outputs:_,...mission}=p.mission,{stages:_s,...shown}=p.decisions;
  await writeFile(join(out,"plan.json"),JSON.stringify({run,at,mission,changeMission,changes:changes??[],decisions:{...p.decisions,changes:{...c.decisions,known:changes!==null},previousRun:env.PREVIOUS_RUN||null,previousBuilds:seen.map(s=>s.role)},backlog}));
  if(env.GITHUB_OUTPUT)appendFileSync(env.GITHUB_OUTPUT,"matrix="+JSON.stringify({include:p.jobs})+"\nclose="+(c.decisions.close.length>0)+"\n");
  say("Factory plan",{status:mission.status,used:used(mission.receipts),...shown,rejected:workers.rejected});
  say("Open changes",{status:changeMission.status,known:changes!==null,used:used(changeMission.receipts),...c.decisions});
}else{
  const plan=JSON.parse((await small(join(third,"factory-plan","plan.json")))??"null");
  // A rerun of only this job keeps the plan of the first attempt. The chain refuses to store one round twice.
  if(!plan||!String(plan.run).startsWith((env.GITHUB_RUN_ID??"1")+"-"))throw new Error("no plan from this round");
  const run=plan.run as string;
  const c=await checkRound({workers,planned:plan.mission.status==="complete"?plan.decisions.selected:[],deferred:plan.decisions.deferred,previous:plan.backlog,stages:plan.decisions.stages,builds:await observed(third),run,at});
  const gaps=[...plan.mission.gaps,...plan.changeMission.gaps,...c.mission.gaps];
  const draft={format:"eaiwork-factory-receipts-v1" as const,seq:past.length+1,run,at,prev:past.at(-1)?.hash??"0".repeat(64),
    commit:env.GITHUB_SHA??execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim(),workerHead:env.WORKER_HEAD??"",
    receipts:[...plan.mission.receipts,...plan.changeMission.receipts,...c.mission.receipts],gaps,
    decisions:{plan:plan.decisions,planStatus:plan.mission.status,checkStatus:c.mission.status,eligible:c.decisions.eligible,backlog:c.decisions.backlog,faultyTrials:c.decisions.faultyTrials,assignments:gapAssignments(gaps)}};
  const bundle:Bundle={...draft,hash:bundleHash(draft)};
  readBundles([...texts,JSON.stringify(bundle)]);
  // A blocked plan or check admits nothing, whatever the builds look like.
  const eligible=plan.mission.status==="complete"&&c.mission.status==="complete"?c.decisions.eligible:[];
  await writeFile(join(out,"check.json"),JSON.stringify({bundle,eligible,refused:[...plan.mission.refused,...plan.changeMission.refused,...c.mission.refused]}));
  await mkdir(join(out,"chain"));
  for(const [i,t] of [...texts,JSON.stringify(bundle)+"\n"].entries())await writeFile(join(out,"chain",String(i+1).padStart(6,"0")+".json"),t);
  say("Factory check",{status:c.mission.status,used:used(c.mission.receipts),eligible,backlog:c.decisions.backlog.map(({stages:_,...b})=>b),faultyTrials:c.decisions.faultyTrials,assignments:gapAssignments(gaps),bundle:bundle.hash,seq:bundle.seq,prev:bundle.prev});
}
