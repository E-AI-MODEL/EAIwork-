import {randomUUID} from "node:crypto";
import type {OpsStore} from "./store.ts";
import {catalogOverview,selectWorker, type RuntimeInventory} from "./selector.ts";
import {hasCatalogueRecipe} from "./catalogue-builder.ts";
import {CI_WORKER_POLICY} from "./ci-worker-contract.ts";
import type {OpsState} from "./registry.ts";

import {CI_SOURCE_CANDIDATE,CI_TRIAGE_VERSION,intakeFindingValid,validRepository,validWorkflow,type RepoIntakeFinding} from "./intake-record.ts";
const key = (f: RepoIntakeFinding) => f.repository.toLowerCase()+":"+f.workflow+":"+f.runId;

/** Observations are typed evidence, not commands from issues, logs or pull requests. */
export function intakeQueue(state: OpsState, inventory: RuntimeInventory) {
  const triaged=new Set(state.history.flatMap(({event})=>event.type==="intake.triaged"?[key(event.finding)]:[]));
  return state.history.flatMap(({event})=>{
    if(event.type!=="intake.observe")return [];
    const f=event.finding;
    if(triaged.has(key(f)))return [{...f,id:key(f),disposition:"triaged",workerId:"ci-triage"}];
    const selection=selectWorker({taskKind:f.kind},state,inventory);
    const registered=selection.matches.filter(m=>m.stage!=="design-only");
    const disposition=selection.selectedWorkerId?"worker-available":
      !registered.length?"builder-needed":
      registered.some(m=>m.reason==="adapter-missing")?"adapter-needed":
      registered.some(m=>m.stage==="candidate")?"test-or-release-needed":
      "registered-worker-blocked";
    return [{...f,id:key(f),disposition,workerId:selection.selectedWorkerId}];
  });
}

/** Read the same registry, runner inventory and mission journal used by EAIwork. */
export function workerDirectory(state: OpsState, inventory: RuntimeInventory) {
  const versions=Object.values(state.workerVersions).flatMap(Object.values);
  return {
    native:[{
      id:"ci-triage",version:CI_TRIAGE_VERSION,entry:"repo-review",
      finished:state.history.filter(e=>e.event.type==="intake.triaged"&&e.event.workerVersion===CI_TRIAGE_VERSION).length,
    },{
      id:CI_SOURCE_CANDIDATE.id,version:CI_SOURCE_CANDIDATE.version,entry:"repo-review",
      stage:state.workerVersions[CI_SOURCE_CANDIDATE.id]?.[CI_SOURCE_CANDIDATE.version]?.stage??"unregistered",
      policy:CI_WORKER_POLICY.id,
      finished:state.history.filter(e=>e.event.type==="intake.candidate-output"&&e.event.policy===CI_WORKER_POLICY.id).length,
    }],
    designs:catalogOverview(state,inventory).workers.filter(b=>b.group!=="maatwerk").map(role=>{
      const match=selectWorker({taskKind:role.taskKinds[0]},state,inventory).matches.find(m=>m.workerId===role.id);
      const decision=match?.canConsider?"use-registered":
        role.registryStage!=="unregistered"?"wait-registered-block":
        hasCatalogueRecipe(role.id)?"build-reviewed-recipe":
        role.implementation.reference?"wait-no-task-adapter":"wait-no-reviewed-recipe";
      return {...role,plan:{decision,blocker:decision==="wait-registered-block"?match?.reason??"registration-mismatch":null}};
    }),
    workers:versions.map(w=>{
      const c=w.contract;
      const active=state.workers[c.id]?.contract.version===c.version;
      const runs=Object.values(state.missions).flatMap(m=>Object.values(m.tasks)).filter(t=>
        t.run?.workerId===c.id&&t.run?.workerVersion===c.version);
      return {id:c.id,version:c.version,lifecycle:w.stage,activeVersion:active,
        adapterPresent:active&&inventory.adapterIds.includes(c.id),
        releaseEvidence:w.releaseEvidence??null,
        measurements:state.measurements.filter(m=>m.workerId===c.id&&m.version===c.version).length,
        taskKinds:c.taskKinds,
        running:runs.filter(t=>t.status==="running").length,
        finished:runs.filter(t=>t.status==="done"||t.status==="failed").length};
    }).sort((a,b)=>a.id.localeCompare(b.id)||a.version.localeCompare(b.version)),
  };
}

export type RepoIntakeConfig={repositories:{repository:string;workflow:string}[]};
function validateConfig(config:RepoIntakeConfig) {
  if(!config||typeof config!=="object"||Object.keys(config).length!==1||
     !Array.isArray(config.repositories)||!config.repositories.length||config.repositories.length>200)
    throw new Error("configure 1 to 200 repository/workflow pairs");
  const seen=new Set<string>();
  for(const entry of config.repositories){
    if(!entry||Object.keys(entry).length!==2||!validRepository(entry.repository)||!validWorkflow(entry.workflow))
      throw new Error("invalid repository/workflow pair");
    const id=entry.repository.toLowerCase()+"/"+entry.workflow;
    if(seen.has(id))throw new Error("duplicate repository/workflow pair");
    seen.add(id);
  }
}

/** Fixed GET, no checkout, no source text or logs, and no remote side effects. */
export async function collectRepoIntake(store:OpsStore,config:RepoIntakeConfig,options:{
  token?:string;read?:typeof fetch;inventory:RuntimeInventory;
}) {
  validateConfig(config);
  if(!store.verify().ok)throw new Error("operations journal verification failed");
  const read=options.read??fetch;
  const seen=new Set(store.snapshot().history.flatMap(e=>e.event.type==="intake.observe"?[key(e.event.finding)]:[]));
  const checked:{repository:string;workflow:string;status:"recorded"|"already-recorded"|"no-failure"|"no-run"|"unavailable";observedAt:string;finding?:RepoIntakeFinding}[]=[];
  for(const {repository,workflow} of config.repositories){
    const row=(status:typeof checked[number]["status"],finding?:RepoIntakeFinding)=>
      checked.push({repository,workflow,status,observedAt:new Date().toISOString(),...(finding?{finding}:{})});
    const base="https://api.github.com/repos/"+repository;
    const get=(url:string)=>read(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{
      Accept:"application/vnd.github+json","User-Agent":"EAIwork-intake",
      ...(options.token?{Authorization:"Bearer "+options.token}:{}),
    }});
    let runs:unknown,branch:string;
    try{
      const metadata=await get(base);
      if(!metadata.ok){row("unavailable");continue}
      const repo=await metadata.json();
      if(typeof repo?.full_name!=="string"||repo.full_name.toLowerCase()!==repository.toLowerCase()||
         typeof repo.default_branch!=="string"||!repo.default_branch||repo.default_branch.length>255){
        row("unavailable");continue;
      }
      branch=repo.default_branch;
      const response=await get(base+"/actions/workflows/"+workflow+
        "/runs?event=push&status=completed&per_page=1&branch="+encodeURIComponent(branch));
      if(!response.ok){row("unavailable");continue}
      runs=(await response.json()).workflow_runs;
    }catch{row("unavailable");continue}
    if(!Array.isArray(runs)||runs.length>1){row("unavailable");continue}
    if(!runs.length){row("no-run");continue}
    const run=runs[0];
    const finding:RepoIntakeFinding={repository,workflow,runId:run?.id,commit:run?.head_sha,kind:"ci-report"};
    if(!intakeFindingValid(finding)||run?.event!=="push"||run?.status!=="completed"||
       run?.head_branch!==branch||typeof run?.head_repository?.full_name!=="string"||
       run.head_repository.full_name.toLowerCase()!==repository.toLowerCase()||
       typeof run?.conclusion!=="string"){row("unavailable");continue}
    if(run.conclusion!=="failure"){row("no-failure");continue}
    if(seen.has(key(finding))){row("already-recorded",finding);continue}
    store.append({id:"ops-"+randomUUID(),at:new Date().toISOString(),
      actor:{kind:"check",id:"check:repo-intake"},event:{type:"intake.observe",finding}});
    seen.add(key(finding));row("recorded",finding);
  }
  return {checked,queue:intakeQueue(store.snapshot(),options.inventory)};
}
