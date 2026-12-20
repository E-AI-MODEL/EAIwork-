/**
 * First browser-only EAIwork vertical slice.
 * Reuses the native mission reducer, worker registry, selection and Builder.
 * No arbitrary code, shell, repository access, models, or automatic release.
 */
import {applyOps,emptyOps,type OpsState,type OpsEnvelope,type OpsEvent} from "../../operations/src/registry.ts";
import {proposeComposedWorker} from "../../operations/src/builder.ts";
import {dashboardContract,safeDashboardContract,evaluateDashboardFixtures,
  parseDashboardCsv,buildCsvDashboard,renderCsvDashboardHtml} from "../../operations/src/csv-dashboard.ts";
import {evaluateComposedFixture,runPureTextAdapter,safeComposition} from "../../operations/src/pure-text.ts";
import {missionProgress,blockingConstraints} from "../../operations/src/missions.ts";
import {selectWorker} from "../../operations/src/selector.ts";
import {inspectMissionWorkerNeedsWithInventory} from "../../operations/src/worker-needs.ts";
import {chooseExecutionSite,CLOUD_PILOT_SITES,type ExecutionPreference} from "../../operations/src/execution-site.ts";

export type CloudAction=
  | {type:"create";title:string;text:string}
  | {type:"submit";instruction:string;sourceText?:string;executionPreference?:ExecutionPreference}
  | {type:"route";missionId:string;expectedRevision:number;executionPreference:ExecutionPreference}
  | {type:"prepare";missionId:string}
  | {type:"release";missionId:string}
  | {type:"run";missionId:string};

const idPattern=/^mission-[a-z0-9-]{8,55}$/;
const inventory={adapterIds:["text-inspector","csv-dashboard-renderer"],capabilities:[],grantedPermissions:[],
  supportedModelSizes:["deterministic"] as const};
const person=(actorId:string)=>({kind:"person" as const,id:actorId});
/** A bounded, explicit intent check. Never interpret a title like "build" as executable code. */
export const cloudDashboardIntent=(instruction:string):boolean=>
  /\b(dashboard|dashboards)\b/i.test(instruction)&&
  /\b(bouw|maak|genereer|ontwikkel|creëer|creeer)\b/i.test(instruction);
export const cloudCsvCandidate=(source:string):boolean=>
  typeof source==="string"&&/[\r\n]/.test(source)&&/[,;\t]/.test(source.split(/[\r\n]/,1)[0]);
export function cloudRequestKind(instruction:string,sourceText=""):"text-inspect"|"csv-dashboard"|"request-review"{
  if(cloudDashboardIntent(instruction)&&cloudCsvCandidate(sourceText))return "csv-dashboard";
  const text=instruction.toLowerCase();
  const safeTextIntent=/\b(inspecteer|tekstinspectie|tel(?:len)?\s+(?:(?:de|het)\s+)?(?:aantal\s+)?(?:woorden|tekens|regels)|hoeveel\s+(?:woorden|tekens|regels)|analyseer\s+(?:de|dit|mijn|een)\s+tekst|controleer\s+(?:de|dit|mijn|een)\s+tekst)\b/i;
  const differentTask=/\b(bouw|bouwen|maak|maken|ontwikkel|programmeer|publiceer|verstuur|mail|verwijder|github|dashboard|website|app|code|deploy|worker|shell|terminal)\b/i;
  return sourceText.trim()&&safeTextIntent.test(text)&&!differentTask.test(text)
    ?"text-inspect":"request-review";
}
/** A text-only request without its source is incomplete, not a worker failure. */
export const cloudNeedsSource=(instruction:string):boolean=>
  cloudRequestKind(instruction,"testtekst")==="text-inspect";
const checker={kind:"check" as const,id:"check:builtins"};
const event=(actor:OpsEnvelope["actor"],e:OpsEvent):OpsEnvelope=>
  ({id:"event-"+crypto.randomUUID(),at:new Date().toISOString(),actor,event:e});
const deny=(message:string):never=>{throw new Error(message)};
export function validateCloudAction(value:unknown):CloudAction {
  if(!value||typeof value!=="object"||Array.isArray(value))return deny("Ongeldige opdracht");
  const a=value as Record<string,unknown>;
  if(a.type==="submit"){
    if(Object.keys(a).some(k=>!["type","instruction","sourceText","executionPreference"].includes(k))||
      typeof a.instruction!=="string"||!a.instruction.trim()||a.instruction.length>1500||
      (a.executionPreference!==undefined&&!["auto","local","cloud"].includes(String(a.executionPreference)))||
      (a.sourceText!==undefined&&
        (typeof a.sourceText!=="string"||a.sourceText.length>10000)))
      return deny("Beschrijf de opdracht in maximaal 1500 tekens en voeg eventueel een tekst toe");
    if(cloudNeedsSource(a.instruction)&&
       (typeof a.sourceText!=="string"||!a.sourceText.trim()))
      return deny("Voor deze tekstcontrole ontbreekt de brontekst. Voeg eerst een tekst toe.");
    // A request without CSV remains a queued, non-executed native mission.
    // Historical requests and freeform planning are never silently rejected.
    if(cloudDashboardIntent(a.instruction)&&
       typeof a.sourceText==="string"&&cloudCsvCandidate(a.sourceText))
      parseDashboardCsv(a.sourceText);
    return {type:"submit",instruction:a.instruction.trim(),
      ...(typeof a.sourceText==="string"?{sourceText:a.sourceText}:{}),
      ...(a.executionPreference===undefined?{}:
        {executionPreference:a.executionPreference as ExecutionPreference})};
  }
  if(a.type==="create"){
    if(Object.keys(a).some(k=>!["type","title","text"].includes(k))||
       typeof a.title!=="string"||!a.title.trim()||a.title.length>160||
       typeof a.text!=="string"||!a.text.trim()||a.text.length>12000)
      return deny("Titel of tekst ontbreekt of is te lang");
    return {type:"create",title:a.title.trim(),text:a.text};
  }
  if(a.type==="route"){
    if(Object.keys(a).some(k=>!["type","missionId","expectedRevision","executionPreference"].includes(k))||
       typeof a.missionId!=="string"||!idPattern.test(a.missionId)||
       !Number.isSafeInteger(a.expectedRevision)||Number(a.expectedRevision)<1||
       typeof a.executionPreference!=="string"||
       !["auto","local","cloud"].includes(a.executionPreference))
      return deny("Ongeldige uitvoerkeuze of verouderde opdracht");
    return {type:"route",missionId:a.missionId,expectedRevision:a.expectedRevision as number,
      executionPreference:a.executionPreference as ExecutionPreference};
  }
  if(["prepare","release","run"].includes(String(a.type))&&
     Object.keys(a).length===2&&typeof a.missionId==="string"&&idPattern.test(a.missionId))
    return a as CloudAction;
  return deny("Alleen de ondersteunde tekstproef is beschikbaar");
}
export function cloudView(state:OpsState) {
  const missions=Object.values(state.missions).slice(-30).reverse().map(m=>{
    const task=m.tasks["task-inspect"];
    const progress=missionProgress(m);
    const need=inspectMissionWorkerNeedsWithInventory(state,m.plan.id,{
      ...inventory,adapterIds:[...inventory.adapterIds],
      supportedModelSizes:[...inventory.supportedModelSizes],
    },["text-inspect","csv-dashboard"]).needs.find(n=>n.taskId===task?.spec.id)??null;
    const sourceMissing=task?.spec.taskKind==="request-review"&&
      typeof m.plan.sourceInstruction==="string"&&
      cloudNeedsSource(m.plan.sourceInstruction)&&
      task?.spec.input?.text===m.plan.sourceInstruction;
    const csvMissing=task?.spec.taskKind==="request-review"&&
      typeof m.plan.sourceInstruction==="string"&&
      cloudDashboardIntent(m.plan.sourceInstruction)&&
      task?.spec.input?.text===m.plan.sourceInstruction;
    const location=chooseExecutionSite(
      task?.spec.taskKind??"request-review",m.plan.executionPreference??"auto",CLOUD_PILOT_SITES);
    return {id:m.plan.id,title:m.plan.title,createdAt:m.createdAt,
      revision:m.revision,progress,status:task?.status??"unknown",
      sourceMissing,csvMissing,
      taskKind:task?.spec.taskKind??"unknown",
      execution:location,
      requestedOutcome:m.plan.sourceInstruction??null,
      need:csvMissing?{
        status:"source-required",reason:"Er ontbreken CSV-gegevens. Voeg CSV met kolomnamen en proefrijen toe.",
        workerId:"csv-dashboard-renderer",
      }:sourceMissing?{
        status:"source-required",reason:"Er ontbreekt brontekst. Voeg de tekst toe om deze inspectie uit te voeren.",
        workerId:"text-inspector",
      }:need?{status:need.status,reason:need.reason,workerId:need.workerId}:null,
      output:task?.run?.output??null,verification:task?.run?.verification??null,
      owner:m.createdBy};
  });
  const worker=state.workers["text-inspector"];
  const dashboardWorker=state.workers["csv-dashboard-renderer"];
  return {missions,availableExecutionSites:CLOUD_PILOT_SITES,
    dashboardWorker:dashboardWorker?{
      id:dashboardWorker.contract.id,version:dashboardWorker.contract.version,
      stage:dashboardWorker.stage,releaseEvidence:dashboardWorker.releaseEvidence??null,
    }:null,worker:worker?
    {id:worker.contract.id,version:worker.contract.version,stage:worker.stage,
      releaseEvidence:worker.releaseEvidence??null}:null,
    journalLength:state.history.length,
    note:"Uitvoering is niet hetzelfde als onafhankelijke inhoudelijke verificatie."};
}
/** A transition only proposes events. The Durable Object commits them together. */
export async function cloudTransition(state:OpsState,input:unknown,actorId:string):
  Promise<{events:OpsEnvelope[];result:Record<string,unknown>;next:OpsState}> {
  if(typeof actorId!=="string"||!/^person:[a-z0-9-]{5,70}$/.test(actorId))
    throw new Error("Verifieer eerst de gebruiker");
  if(state.history.length>160)throw new Error("Werklog is vol; export en beoordeling nodig");
  const action=validateCloudAction(input),events:OpsEnvelope[]=[];
  const push=(actor:OpsEnvelope["actor"],e:OpsEvent)=>events.push(event(actor,e));
  let result:Record<string,unknown>={};
  if(action.type==="create"||action.type==="submit"){
    if(Object.keys(state.missions).length>=30)throw new Error("Maximaal 30 opdrachten in deze proef");
    const id="mission-"+crypto.randomUUID().replaceAll("-","").slice(0,20);
    const isRequest=action.type==="submit";
    const kind=isRequest?cloudRequestKind(action.instruction,action.sourceText):"text-inspect";
    const executionPreference=isRequest?(action.executionPreference??"auto"):"cloud";
    const placement=chooseExecutionSite(kind,executionPreference,CLOUD_PILOT_SITES);
    const instruction=isRequest?action.instruction:"Voer een deterministische tekstinspectie uit";
    const title=isRequest?instruction.split("\n")[0].slice(0,120):action.title;
    const inputText=isRequest?(action.sourceText||instruction):action.text;
    push(person(actorId),{type:"mission.create",plan:{
      id,title,goal:instruction,
      ...(isRequest?{sourceInstruction:instruction,executionPreference}:{}),
      tasks:[{id:"task-inspect",title:kind==="text-inspect"?"Tekstinspectie":
        kind==="csv-dashboard"?"CSV-dashboard samenstellen":"Nog niet ondersteunde opdracht",
        taskKind:kind,effect:"local",
        dependsOn:[],input:{text:inputText}}],
    }});
    result={missionId:id,stage:kind==="request-review"?"unsupported":
      placement.site==="cloud"?"queued":"awaiting-executor",
      taskKind:kind,execution:placement};
  }else{
    const m=state.missions[action.missionId];
    if(!m)throw new Error("Onbekende opdracht");
    if(m.createdBy!==actorId)throw new Error("Alleen de eigenaar kan deze opdracht wijzigen");
    if(action.type==="route"){
      push(person(actorId),{type:"mission.execution.select",missionId:action.missionId,
        expectedRevision:action.expectedRevision,executionPreference:action.executionPreference});
      result={stage:"route-selected",missionId:action.missionId,
        execution:chooseExecutionSite(m.tasks["task-inspect"]?.spec.taskKind??"request-review",
          action.executionPreference,CLOUD_PILOT_SITES)};
    }else{
    const task=m.tasks["task-inspect"];
    if(!task||!["text-inspect","csv-dashboard"].includes(task.spec.taskKind)||
       task.spec.effect!=="local"||blockingConstraints(m,task.spec.id).length)
      throw new Error("Deze opdracht is niet geschikt voor deze vaste worker");
    const location=chooseExecutionSite(task.spec.taskKind,
      m.plan.executionPreference??"auto",CLOUD_PILOT_SITES);
    if(location.site!=="cloud")
      throw new Error("De gekozen uitvoeromgeving is niet gekoppeld. Geen uitvoering of workerbouw gestart.");
    const isDashboard=task.spec.taskKind==="csv-dashboard";
    const workerId=isDashboard?"csv-dashboard-renderer":"text-inspector";
    if(action.type==="prepare"){
      if(task.status!=="queued"||m.paused||m.automation?.enabled)
        throw new Error("Opdracht is niet vrijgegeven voor workerbouw");
      if(state.workers[workerId])
        throw new Error("Er bestaat al een worker. Bekijk de toelatingsstatus.");
      const proposal=isDashboard?{contract:dashboardContract()}:
        proposeComposedWorker("text-inspector","Tekstinspectie");
      const check=isDashboard?evaluateDashboardFixtures(proposal.contract):
        evaluateComposedFixture(proposal.contract);
      if(check.numerator!==check.denominator||check.denominator<3)
        throw new Error("De werkelijke fixtures zijn niet geslaagd");
      push(person(actorId),{type:"worker.register",contract:proposal.contract});
      const evidenceRef="builtin-fixtures:"+crypto.randomUUID();
      push(checker,{type:"quality.record",measurement:{
        id:"measure-"+crypto.randomUUID(),workerId:proposal.contract.id,
        version:proposal.contract.version,taskKind:check.taskKind,dataset:check.dataset,
        suiteVersion:check.suiteVersion,cohort:check.cohort,metric:check.metric,
        numerator:check.numerator,denominator:check.denominator,
        measuredAt:new Date().toISOString(),evidenceRef,
      }});
      result={stage:"candidate-tested",workerId,tests:check.denominator,
        approvalRequired:true};
    }else if(action.type==="release"){
      const w=state.workers[workerId];
      if(w?.stage!=="candidate"||!(isDashboard?safeDashboardContract(w.contract):safeComposition(w.contract)))
        throw new Error("Geen passende geteste kandidaat voor toelating");
      const evidence=[...state.measurements].reverse().find(meas=>
        meas.workerId===w.contract.id&&meas.version===w.contract.version&&
        meas.suiteVersion===w.contract.testSuite&&
        meas.metric==="fixture-pass"&&meas.numerator===meas.denominator&&meas.denominator>=3);
      if(!evidence)throw new Error("Geteste versie of meetbewijs ontbreekt");
      push(person(actorId),{type:"worker.release",id:w.contract.id,
        version:w.contract.version,evidenceRef:evidence.evidenceRef});
      result={stage:"ready",workerId:w.contract.id,approvedBy:actorId};
    }else if(action.type==="run"){
      const w=state.workers[workerId];
      if(w?.stage!=="ready"||!(isDashboard?safeDashboardContract(w.contract):safeComposition(w.contract)))
        throw new Error("Geen vrijgegeven, ondersteunde worker beschikbaar");
      if(task.status!=="queued"||m.paused||m.automation?.enabled)
        throw new Error("Opdracht is niet klaar voor uitvoering");
      const selected=selectWorker({taskKind:task.spec.taskKind},state,{
        adapterIds:[...inventory.adapterIds],capabilities:[],grantedPermissions:[],
        supportedModelSizes:["deterministic"],
      });
      if(selected.selectedWorkerId!==w.contract.id)
        throw new Error("De workerselectie geeft geen toestemming");
      const inputText=task.spec.input?.text;
      if(typeof inputText!=="string")throw new Error("Taaktekst ontbreekt");
      const input={text:inputText};
      const runId="run-"+crypto.randomUUID().replaceAll("-","").slice(0,20);
      const inputHash=await digest(input);
      const started=new Date().toISOString(),stamp=Date.now();
      const output=isDashboard?await (async()=>{
        const data=buildCsvDashboard(inputText,m.plan.sourceInstruction??m.plan.title);
        const html=renderCsvDashboardHtml(data);
        const artifactSha256=await digestBytes(html);
        return {...data,artifactSha256};
      })():runPureTextAdapter("text-inspect",input);
      const outputHash=await digest(output);
      push({kind:"system",id:"system:mission-runner"},{type:"task.started",missionId:action.missionId,taskId:task.spec.id,
        run:{runId,workerId:w.contract.id,workerVersion:w.contract.version,
          adapterId:task.spec.taskKind,inputHash,startedAt:started,verification:"not-evaluated"}});
      push({kind:"system",id:"system:mission-runner"},
        {type:"task.completed",missionId:action.missionId,taskId:task.spec.id,
          runId,finishedAt:new Date().toISOString(),elapsedMs:Math.max(0,Date.now()-stamp),
          output,outputHash});
      result={stage:"done",missionId:action.missionId,output,verification:"not-evaluated"};
    }
    }
  }
  let next=state;
  for(const envelope of events)next=applyOps(next,envelope);
  // Side-effect-free, explicitly requested text inspection may reuse an
  // already released worker. No implicit building, release or external action.
  if(action.type==="submit"&&["text-inspect","csv-dashboard"].includes(String(result.taskKind))&&
     result.stage==="queued"&&
     selectWorker({taskKind:String(result.taskKind)},next,{
       ...inventory,adapterIds:[...inventory.adapterIds],
       supportedModelSizes:[...inventory.supportedModelSizes],
     }).selectedWorkerId===(result.taskKind==="csv-dashboard"?"csv-dashboard-renderer":"text-inspector")){
    const run=await cloudTransition(next,{type:"run",missionId:String(result.missionId)},actorId);
    events.push(...run.events);
    next=run.next;
    result={...result,stage:"done",execution:run.result};
  }
  return {events,result,next};
}
export async function digest(value:unknown):Promise<string>{
  const bytes=new TextEncoder().encode(JSON.stringify(value));
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
export async function digestBytes(text:string):Promise<string>{
  const data=new TextEncoder().encode(text);
  const hash=await crypto.subtle.digest("SHA-256",data);
  return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
export {emptyOps};
