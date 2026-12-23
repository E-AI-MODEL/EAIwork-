/**
 * One round: check what exists, switch off what broke, admit or repair what passes.
 * All decisions use code from the checkout. The worker branch and the builds are data only.
 */
import {constants} from "node:fs";
import {mkdir,open,readdir,rm,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {appendLedger,readLedger,type LedgerEvent,type LedgerState} from "./autonomy-ledger.ts";
import {GATE_FILES,GATE_LIMITS,GATE_ROOT,judgeCandidate} from "./autonomy-gate.ts";
import {contractCases,parseCases} from "./autonomous-builder.ts";
import {behaviourKey,canonical,contractSha256,readBuildContract,sha256} from "./build-contract.ts";
import {checkCandidate,containerRunner,type RunCandidate} from "./isolated-candidate.ts";
import {seedContracts} from "./seed-contracts.ts";

export const LEDGER="generated/ledger.jsonl";
const missing=(e:unknown)=>(e as {code?:string})?.code==="ENOENT";
/** Check and read the same open file. Links are not followed, so a swapped path cannot slip in between. */
async function text(path:string):Promise<string|null>{
  let file;try{file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}catch(e){if(missing(e))return null;throw e;}
  try{
    const info=await file.stat();
    if(!info.isFile()||info.size>(path.endsWith(".jsonl")?4_194_304:GATE_LIMITS.maxFileBytes))throw new Error("unexpected file");
    return await file.readFile("utf8");
  }finally{await file.close();}
}
const names=async(dir:string)=>{try{return (await readdir(dir)).sort();}catch(e){if(missing(e))return [];throw e;}};
async function files(dir:string):Promise<Record<string,string>|null>{
  const out:Record<string,string>={};
  if((await names(dir)).join()!==GATE_FILES.join())return null;
  for(const f of GATE_FILES)out[f]=(await text(join(dir,f)))!;
  return out;
}
export const loadLedger=async(data:string)=>await text(join(data,LEDGER))??"";

/** Why a stored worker no longer counts, or null when it still does. */
async function problem(f:Record<string,string>|null,role:string,state:LedgerState,run:RunCandidate):Promise<string|null>{
  if(!f)return "files";
  const want=state.workers[role].subject;
  try{
    const contract=readBuildContract(f["contract.json"]),cases=parseCases(JSON.stringify({cases:JSON.parse(f["cases.json"])}),contract);
    if(contract.role!==role||contractSha256(contract)!==want.contractSha256)return "contract-hash";
    if(sha256(canonical(cases))!==want.casesSha256)return "cases-hash";
    if(sha256(f["worker.js"])!==want.sourceSha256)return "source-hash";
    const v=await checkCandidate(contract,f["worker.js"],[...contractCases(contract),...cases],run);
    // No sandbox means no knowledge. Stop the round instead of blaming the worker.
    if(v.status==="unavailable")throw Object.assign(new Error("sandbox unavailable: "+v.reason),{sandbox:true});
    return v.status==="passed"?null:v.reason!;
  }catch(e){if((e as {sandbox?:boolean}).sandbox)throw e;return "unreadable";}
}

/** Structure and hashes only, without running code. Fails on anything the ledger does not explain. */
export async function verifyStore(data:string):Promise<LedgerState>{
  const state=readLedger(await loadLedger(data));
  const active=Object.keys(state.workers).filter(r=>state.workers[r].status==="active").sort(),found=await names(join(data,GATE_ROOT));
  if(found.join()!==active.join())throw new Error("worker folders do not match the ledger");
  const idle:RunCandidate=async()=>({status:"failed",reason:"load"});
  for(const role of active){
    const p=await problem(await files(join(data,GATE_ROOT,role)),role,state,idle);
    if(p!=="run:load")throw new Error("stored worker differs from the ledger: "+role+" "+p);
  }
  return state;
}

export type Job={id:string;mode:"calibration"|"seed"|"catalogue";offset:number;role:string};
/** Only build what is missing or broken. The calibration role and two free roles always run as a trial. */
export function planBuilds(state:LedgerState):Job[]{
  const seeds=seedContracts().map((c,i)=>({c,i})).filter(({c})=>{const w=state.workers[c.role];return !w||w.status==="off";});
  // A broken worker goes before a new one.
  seeds.sort((a,b)=>Number(!!state.workers[b.c.role])-Number(!!state.workers[a.c.role])||a.i-b.i);
  return [{id:"calibration",mode:"calibration",offset:0,role:"duration-totaller"},
    ...seeds.map(({c,i})=>({id:"seed-"+c.role,mode:"seed" as const,offset:i,role:c.role})),
    {id:"catalogue-1",mode:"catalogue",offset:0,role:"open"},{id:"catalogue-2",mode:"catalogue",offset:1,role:"open"}];
}

export type RoundReport={at:string;enabled:boolean;checked:string[];events:LedgerEvent[];notes:string[]};
export async function runRound(o:{data:string;builds:string;enabled:string|undefined;run:string;at:string;resume?:{target:string;person:string};runner?:RunCandidate;faultRunner?:RunCandidate}):Promise<RoundReport>{
  const runner=o.runner??containerRunner(),faults=o.faultRunner??o.runner??containerRunner(5000);
  let ledger=await loadLedger(o.data);
  const report:RoundReport={at:o.at,enabled:o.enabled==="true",checked:[],events:[],notes:[]};
  const state=()=>readLedger(ledger);
  const record=async(event:LedgerEvent)=>{
    ledger=appendLedger(ledger,event,o.at);report.events.push(event);
    if(!report.enabled)return;
    await mkdir(join(o.data,"generated"),{recursive:true});await writeFile(join(o.data,LEDGER),ledger);
  };
  const folder=(role:string)=>join(o.data,GATE_ROOT,role);
  // Anything the ledger does not know was not put there by a round.
  for(const role of await names(join(o.data,GATE_ROOT)))if(state().workers[role]?.status!=="active")throw new Error("unexplained worker folder");
  if(o.resume)await record({type:"decision.resume",...o.resume});

  // 1. Heal: what no longer holds loses its place first.
  for(const role of Object.keys(state().workers).sort()){
    if(state().workers[role].status!=="active")continue;
    const why=await problem(await files(folder(role)),role,state(),runner);report.checked.push(role);
    if(!why)continue;
    await record({type:"worker.failed",role,sourceSha256:state().workers[role].subject.sourceSha256,reason:why.slice(0,200)});
    if(report.enabled)await rm(folder(role),{recursive:true,force:true});
  }
  // 2. Judge every build again. A verdict from another job is never taken over.
  const allowed=new Map(seedContracts().map(c=>[c.role,contractSha256(c)]));
  const candidates:{role:string;files:Record<string,string>|null}[]=[];
  for(const id of await names(o.builds)){
    const summary=await text(join(o.builds,id,"summary.json"));if(!summary)continue;
    const s=JSON.parse(summary);
    // Only contracts with a meaning set by a person. Drafted contracts stay in the trial.
    if(s.mode!=="seed"||!allowed.has(s.role))continue;
    const f:Record<string,string>={};for(const n of GATE_FILES){const t=await text(join(o.builds,id,n));if(t!==null)f[n]=t;}
    candidates.push({role:s.role,files:Object.keys(f).length===GATE_FILES.length?f:null});
  }
  candidates.sort((a,b)=>Number(!!state().workers[b.role])-Number(!!state().workers[a.role])||(a.role<b.role?-1:1));
  for(const c of candidates){
    const known=state().workers[c.role];
    if(known&&known.status!=="off"){report.notes.push(c.role+": already "+known.status);continue;}
    let refusal="not-built",subject=null;
    if(c.files){
      const others=[];
      for(const [role,w] of Object.entries(state().workers))if(w.status==="active"&&role!==c.role){
        const other=await text(join(folder(role),"contract.json"));if(other)others.push({role,behaviour:behaviourKey(readBuildContract(other))});
      }
      const v=await judgeCandidate({role:c.role,files:c.files,changes:GATE_FILES.map(f=>({status:"A",path:GATE_ROOT+c.role+"/"+f}))},
        // The daily maximum limits growth. A repair adds nothing new.
        {enabled:o.enabled,admittedToday:known?0:state().admittedOn[o.at.slice(0,10)]??0,known:others},runner,faults);
      if(v.decision==="unavailable")throw new Error("sandbox unavailable: "+v.reason);
      if(v.decision==="admit"&&v.subject?.contractSha256===allowed.get(c.role))subject=v.subject;
      else refusal=v.decision==="admit"?"contract:not-a-seed":v.reason;
      if(!subject&&v.checksPassed){report.notes.push(c.role+": "+refusal);continue;}
    }
    if(!subject){
      if(known)await record({type:"repair.failed",role:c.role,reason:refusal.slice(0,200),run:o.run});
      else report.notes.push(c.role+": "+refusal);
      continue;
    }
    await mkdir(folder(c.role),{recursive:true});
    for(const f of GATE_FILES)await writeFile(join(folder(c.role),f),c.files![f]);
    await record({type:known?"worker.repaired":"worker.admitted",role:c.role,subject,run:o.run});
  }
  if(report.enabled)await verifyStore(o.data);
  return report;
}
