/**
 * The factory organises its next round with its own workers.
 *
 * Plan: which gaps may be worked on, how far did each get, what fits in this round?
 * Check: are the build records well formed, do all sources agree, was everything delivered, what is next?
 * The workers calculate. Reading facts, checking answers and acting on them stays in this file.
 */
import {workerCatalog} from "./catalog.ts";
import {catalogLink} from "./catalog-links.ts";
import {catalogueBuildQueue} from "./catalogue-build-queue.ts";
import {canonical,contractSha256,sha256} from "./build-contract.ts";
import {runFactoryMission,type FactoryTask,type Gap,type MissionRun} from "./factory-execution.ts";
import type {FactoryWorkers} from "./factory-workers.ts";
import type {LedgerState} from "./autonomy-ledger.ts";
import type {Job} from "./autonomy-round.ts";
import type {RunCandidate} from "./isolated-candidate.ts";
import {seedContracts} from "./seed-contracts.ts";

/** Two seed builds per round: enough for the daily maximum over four rounds, and a real choice to make. */
export const SEED_SLOTS=2;
export type Stage={name:string;done:number;total:number};
/** What a finished build job left behind, read as data. */
export type Observed={role:string;mode:string;summary:Record<string,any>;record:Record<string,any>|null;files:Record<string,string>};
/** `waited` counts the rounds in a row in which a role was not chosen. */
export type Backlog={role:string;reason:string;waited:number;
  /** Last measured stages. They stay with a role while it waits. */
  stages?:Stage[]}[];
type Common={workers:FactoryWorkers;run:string;at:string;runner?:RunCandidate};
const same=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
const number=(s:unknown)=>/^(?:unnoticed-faults|wrong-answer):(\d+)-of-(\d+)/.exec(String(s));

/** Best result per stage in the last build. Fixed codes only; "3-of-4 wrong" means one of four was right. */
export function stagesOf(o:Observed):Stage[]{
  const best=(log:unknown,name:string):Stage=>{
    const tries=Array.isArray(log)?log:[];if(tries.includes("passed"))return {name,done:4,total:4};
    return {name,done:Math.max(0,...tries.map(t=>{const m=number(t);return m&&+m[2]?Math.floor(4*(+m[2]-+m[1])/+m[2]):0;})),total:4};
  };
  return [{name:"contract",done:o.record||o.files["contract.json"]?4:0,total:4},best(o.summary.caseAttempts,"second-version"),best(o.summary.codeAttempts,"code")];
}

export async function planRound(o:Common&{ledger:LedgerState;previous:Observed[];backlog:Backlog;slots?:number}){
  const slots=o.slots??SEED_SLOTS,seeds=seedContracts().map((c,i)=>({role:c.role,offset:i}));
  const missing=seeds.filter(s=>{const w=o.ledger.workers[s.role];return !w||w.status==="off";});
  const broken=new Set(missing.filter(s=>o.ledger.workers[s.role]).map(s=>s.role)),covered=new Set(o.workers.ready.flatMap(w=>w.taskKinds));
  // Roles without recipe, seed or worker. Those that need web, files or code access are not the factory's to start.
  const queue=catalogueBuildQueue(o.workers.ready.map(w=>w.id)),open=workerCatalog().filter(w=>!covered.has(w.taskKinds[0])&&!seeds.some(s=>s.role===w.id)&&!catalogLink(w.id)&&queue.find(q=>q.role===w.id)?.state==="held");
  const actions=[...missing.map(s=>({id:"build:"+s.role,effect:"local",approved:false})),...open.map(w=>({id:"propose:"+w.id,effect:w.requiredCapabilities.length?"external":"local",approved:false}))];
  // The stored backlog knows most. Artifacts of the previous round only help when nothing was stored yet.
  const seen=missing.flatMap(s=>{
    const build=o.previous.find(p=>p.role===s.role&&p.mode==="seed"),stages=o.backlog.find(b=>b.role===s.role)?.stages??(build&&stagesOf(build));
    return stages?[{role:s.role,stages}]:[];
  });
  const tasks:FactoryTask[]=[{
    id:"scope-work",title:"Separate local work from work that needs a decision",taskKind:"risk-plan",dependsOn:[],inputs:()=>[{actions}],check:"every action is sorted by its declared effect",
    // The package calls unapproved external work blocked. Only a person could approve it, and nobody does so here.
    verify:(_i,[out]:any[])=>same([...out.localCandidates].sort(),actions.filter(a=>a.effect==="local").map(a=>a.id).sort())&&
      same([...out.blocked].sort(),actions.filter(a=>a.effect==="external").map(a=>a.id).sort())&&!out.needsDecision.length,
  },
  ...(seen.length?[{
    id:"measure-progress",title:"Integrate the stages of the previous builds",taskKind:"phase-integrate",dependsOn:[],inputs:()=>seen.map(s=>({phases:s.stages})),check:"totals and open stages recomputed from the same stages",
    verify:(inputs:any[],outs:any[])=>inputs.every((x,i)=>same(outs[i],{done:x.phases.reduce((a:number,p:Stage)=>a+p.done,0),total:x.phases.reduce((a:number,p:Stage)=>a+p.total,0),open:x.phases.filter((p:Stage)=>p.done<p.total).map((p:Stage)=>p.name)})),
  } satisfies FactoryTask]:[]),{
    id:"choose-builds",title:"Choose builds within this round's budget",taskKind:"capacity-plan",dependsOn:["scope-work",...(seen.length?["measure-progress"]:[])],
    check:"budget respected and no waiting build has a higher priority",
    inputs:done=>{
      const local=new Set((done.get("scope-work")?.[0] as any)?.localCandidates??[]),progress=done.get("measure-progress") as any[]|undefined;
      return [{budget:slots,tasks:missing.filter(s=>local.has("build:"+s.role)).map(s=>{
        const i=seen.findIndex(p=>p.role===s.role),p=progress?.[i],at=o.backlog.findIndex(b=>b.role===s.role);
        // Repairs first. Then what came furthest. Waiting adds up, so nothing waits forever; backlog order breaks near ties.
        return {id:s.role,cost:1,priority:broken.has(s.role)?100:Math.min(99,(p?Math.round(80*p.done/p.total):0)+(at>=0?15*o.backlog[at].waited+Math.max(0,4-at):0))};
      })}];
    },
    verify:([x]:any[],[out]:any[])=>{
      const by=new Map<string,any>(x.tasks.map((t:any)=>[t.id,t])),all=[...out.selected,...out.deferred];
      return same([...all].sort(),[...by.keys()].sort())&&out.selected.length===Math.min(x.budget,x.tasks.length)&&out.remaining===x.budget-out.selected.length&&
        out.selected.every((s:string)=>out.deferred.every((d:string)=>by.get(s).priority>=by.get(d).priority));
    },
  }];
  // Nothing missing means nothing to choose.
  const mission=await runFactoryMission({...o,id:"factory-plan",title:"Plan the next build round",goal:"Choose real, permitted gaps within budget",tasks:missing.length?tasks:tasks.slice(0,1)});
  const chosen:string[]=(mission.outputs.get("choose-builds")?.[0] as any)?.selected??[],scope=mission.outputs.get("scope-work")?.[0] as any;
  const pure=open.filter(w=>scope?.localCandidates.includes("propose:"+w.id)).map(w=>w.id),turn=pure.length?Number(BigInt(o.run.split("-")[0].replace(/\D/g,"")||"0")%BigInt(pure.length)):0;
  // A blocked plan builds nothing new. The calibration run still shows whether the models work.
  const jobs:Job[]=[{id:"calibration",mode:"calibration",offset:0,role:"duration-totaller"},
    ...chosen.map(role=>({id:"seed-"+role,mode:"seed" as const,offset:seeds.find(s=>s.role===role)!.offset,role})),
    ...pure.length?[{id:"catalogue-1",mode:"catalogue" as const,offset:0,role:pure[turn]}]:[]];
  return {mission,jobs,decisions:{selected:chosen,stages:Object.fromEntries(seen.map(s=>[s.role,s.stages])) as Record<string,Stage[]>,deferred:(mission.outputs.get("choose-builds")?.[0] as any)?.deferred??[],
    // What the same rule would choose without any measured progress. Shown so the effect of the workers is visible.
    withoutProgress:[...missing].sort((a,b)=>Number(broken.has(b.role))-Number(broken.has(a.role))||(a.role<b.role?-1:1)).slice(0,slots).map(s=>s.role),
    needsPerson:(scope?.blocked??[]).map((x:string)=>x.replace("propose:","")),proposed:pure[turn]??null}};
}

const kind=(v:unknown)=>typeof v==="string"?"text":typeof v==="number"?"number":Array.isArray(v)?"list":"missing";
const EXPECTED={role:"text",contractSha256:"text",casesSha256:"text",sourceSha256:"text",caseAttempts:"list",codeAttempts:"list"} as const;
export async function checkRound(o:Common&{planned:string[];deferred:string[];previous:Backlog;stages?:Record<string,Stage[]>;builds:Observed[]}){
  const seeds=new Map(seedContracts().map(c=>[c.role,contractSha256(c)]));
  const builds=o.planned.map(role=>o.builds.find(b=>b.role===role&&b.mode==="seed")).filter(b=>b!==undefined);
  // Every finished build is checked, trials too. Only a planned seed can become eligible.
  const finished=[...builds,...o.builds.filter(b=>b.mode!=="seed")].filter(b=>b.summary.outcome==="candidate-tested");
  const seed=(b:Observed)=>b.mode==="seed";
  const fields=(b:Observed)=>Object.entries(EXPECTED).map(([k,expected])=>({name:k,expected,actual:kind(b.record?.[k])}));
  const claims=(b:Observed)=>{
    const part=(f:string,parse:boolean)=>{const t=b.files[f];if(t===undefined)return "absent";try{return sha256(parse?canonical(JSON.parse(t)):t);}catch{return "unreadable";}};
    const say=(what:string,value:unknown,source:string)=>({key:b.role+":"+what,value:typeof value==="string"&&value.length<=500?value:"absent",source});
    return [...(seed(b)?[say("contract",seeds.get(b.role),"seed")]:[]),say("contract",b.record?.contractSha256,"build-record"),say("contract",part("contract.json",true),"package"),
      say("cases",b.record?.casesSha256,"build-record"),say("cases",part("cases.json",true),"package"),say("source",b.record?.sourceSha256,"build-record"),say("source",part("worker.js",false),"package")];
  };
  const wellFormed=(done:ReadonlyMap<string,unknown[]>)=>finished.filter((_b,i)=>(done.get("check-records")?.[i] as any)?.valid!==false);
  const conflicts=(done:ReadonlyMap<string,unknown[]>)=>new Set<string>(((done.get("compare-sources")?.[0] as any)?.conflicts??[]).map((c:any)=>c.key.split(":")[0]));
  const accepted=(done:ReadonlyMap<string,unknown[]>)=>wellFormed(done).filter(b=>seed(b)&&!conflicts(done).has(b.role)).map(b=>b.role);
  const order=(done:ReadonlyMap<string,unknown[]>)=>{
    const late=(done.get("compare-delivery")?.[0] as any)?.missing??[];
    return [...o.deferred,...o.planned.filter(r=>late.includes(r))].map((role,i)=>({position:i+1,text:role}));
  };
  // One record per role, complete ones only. What is absent here is what the task should report as missing.
  const digest=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
  const traced=()=>[...new Map(finished.map(b=>[b.role,{role:b.role,sourceSha256:b.record?.sourceSha256,inputSha256:b.record?.contractSha256,outputSha256:b.record?.casesSha256}])).values()].filter(r=>digest(r.sourceSha256)&&digest(r.inputSha256)&&digest(r.outputSha256));
  const tasks:FactoryTask[]=[
    ...(finished.length?[{id:"check-records",title:"Check the form of each build record",taskKind:"schema-check",dependsOn:[],inputs:()=>finished.map(b=>({fields:fields(b)})),check:"expected and actual kinds compared again",
      verify:(inputs:any[],outs:any[])=>inputs.every((x,i)=>{const wrong=x.fields.filter((f:any)=>f.expected!==f.actual).map((f:any)=>f.name);return same(outs[i],{wrong,valid:!wrong.length});})} satisfies FactoryTask,
    {id:"compare-sources",title:"Compare what seed, record and package say",taskKind:"consistency-check",dependsOn:["check-records"],inputs:done=>[{records:wellFormed(done).flatMap(claims)}],check:"keys with more than one value recomputed",
      verify:([x]:any[],[out]:any[])=>{const m=new Map<string,Set<string>>();for(const r of x.records)m.set(r.key,(m.get(r.key)??new Set()).add(r.value));
        return same([...m].filter(([,v])=>v.size>1).map(([k])=>k).sort(),out.conflicts.map((c:any)=>c.key).sort());}} satisfies FactoryTask]:[]),
    {id:"compare-delivery",title:"Compare planned and delivered builds",taskKind:"delivery-check",dependsOn:finished.length?["compare-sources"]:[],inputs:done=>[{required:o.planned,delivered:finished.length?accepted(done):[]}],check:"both differences recomputed",
      verify:([x]:any[],[out]:any[])=>same([...out.missing].sort(),x.required.filter((r:string)=>!x.delivered.includes(r)).sort())&&!out.extra.length&&out.matches===!out.missing.length},
    {id:"write-backlog",title:"Integrate what is left into one ordered backlog",taskKind:"result-integrate",dependsOn:["compare-delivery"],inputs:done=>[{parts:order(done)}],check:"same roles in the same order",
      verify:([x]:any[],[out]:any[])=>out.parts===x.parts.length&&out.text===[...x.parts].sort((a:any,b:any)=>a.position-b.position).map((p:any)=>p.text).join(" ")},
    // No package for this yet, so it shows up as a real gap until one is stored.
    {id:"report-provenance",title:"Confirm that every step left a complete digest record",taskKind:"provenance-report",dependsOn:["write-backlog"],
      inputs:()=>[{required:[...new Set(finished.map(b=>b.role))],receipts:traced()}],check:"missing records recomputed",
      verify:([x]:any[],[out]:any[])=>same([...out.missing].sort(),x.required.filter((r:string)=>!x.receipts.some((y:any)=>y.role===r)).sort())},
  ];
  const mission=await runFactoryMission({...o,id:"factory-check",title:"Check this build round",goal:"Let only complete and consistent builds reach the gate",tasks:o.planned.length||o.deferred.length?tasks:[]});
  const done=mission.outputs,ok=mission.status==="complete";
  const text=(done.get("write-backlog")?.[0] as any)?.text as string|undefined;
  // Without an accepted answer there is no permission to go on: nothing is eligible.
  const roles=text!==undefined?text.split(" ").filter(Boolean):[...o.deferred,...((done.get("compare-delivery")?.[0] as any)?.missing??o.planned)];
  const backlog:Backlog=roles.map((role:string)=>{const b=builds.find(x=>x.role===role),stages=b?stagesOf(b):o.stages?.[role],known=stages?{stages}:{};
    if(o.deferred.includes(role))return {role,...known,reason:"deferred",waited:(o.previous.find(x=>x.role===role)?.waited??0)+1};
    return {role,...known,waited:0,reason:!b?"no-build":b.summary.outcome!=="candidate-tested"?String(b.summary.reason??"refused").slice(0,80):!ok?"check-blocked":conflicts(done).has(role)?"sources-disagree":"record-malformed"};});
  // A trial with a faulty record cannot be admitted anyway, but it means the build line itself needs attention.
  const faulty=finished.filter(b=>!seed(b)&&(!wellFormed(done).includes(b)||conflicts(done).has(b.role))).map(b=>b.role);
  return {mission,decisions:{eligible:ok&&finished.length?accepted(done):[],backlog,faultyTrials:faulty}};
}
/** Capabilities the factory missed, most urgent first, as assignments for the next plan. */
export const gapAssignments=(gaps:Gap[])=>[...new Map(gaps.map(g=>[g.taskKind,g])).values()].map(g=>({taskKind:g.taskKind,neededFor:g.task,
  role:workerCatalog().find(w=>w.taskKinds.includes(g.taskKind))?.id??null,nextStep:g.nextStep}));
export type {MissionRun};
