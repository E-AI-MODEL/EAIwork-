/**
 * Run factory work with factory workers and keep an exact receipt of each run.
 * Order, dependencies and duplicate runs are enforced by the existing mission rules. The worker only
 * calculates in the isolated runner; this process checks the answer before anything may use it.
 */
import {applyMissionEvent,validateMissionPlan,type MissionRecord,type MissionPlan} from "./missions.ts";
import {selectWorker} from "./selector.ts";
import {workerBlueprint} from "./catalog.ts";
import {canonical,sha256} from "./build-contract.ts";
import {containerRunner,type RunCandidate} from "./isolated-candidate.ts";
import {factoryRegistryView,type FactoryWorker,type FactoryWorkers} from "./factory-workers.ts";

export type Receipt={
  id:string;mission:string;task:string;taskKind:string;
  worker:string;version:string;origin:FactoryWorker["origin"];sourceSha256:string;contractSha256:string;attestation:string;
  inputs:unknown[];outputs:unknown[];inputSha256:string;outputSha256:string;
  /** The fixed rule that recomputed or cross-checked the answer. */
  check:string;result:"accepted"|"refused";reason:string|null;
};
export type FactoryTask={
  id:string;title:string;taskKind:string;dependsOn:string[];
  inputs(done:ReadonlyMap<string,unknown[]>):unknown[];
  check:string;verify(inputs:unknown[],outputs:unknown[]):boolean;
};
export type Gap={taskKind:string;task:string;nextStep:"register-and-test"|"search-and-build"};
export type MissionRun={mission:string;status:"complete"|"blocked";receipts:Receipt[];gaps:Gap[];outputs:Map<string,unknown[]>;tasks:Record<string,"done"|"failed"|"queued"|"running">;
  /** Generated or signed workers whose answer was refused in this run. */
  refused:{worker:string;sourceSha256:string;reason:string}[]};

export async function runFactoryMission(o:{id:string;title:string;goal:string;tasks:FactoryTask[];workers:FactoryWorkers;run:string;at:string;runner?:RunCandidate}):Promise<MissionRun>{
  const runner=o.runner??containerRunner(),{state,runtime}=factoryRegistryView(o.workers),gaps:Gap[]=[],chosen=new Map<string,FactoryWorker>();
  for(const t of o.tasks){
    const s=selectWorker({taskKind:t.taskKind},state,runtime),w=o.workers.ready.find(x=>x.id===s.selectedWorkerId);
    if(w)chosen.set(t.id,w);else gaps.push({taskKind:t.taskKind,task:t.id,nextStep:s.nextStep==="assign"?"register-and-test":s.nextStep});
  }
  const tasks=o.tasks.filter(t=>chosen.has(t.id)),outputs=new Map<string,unknown[]>(),receipts:Receipt[]=[],refused:MissionRun["refused"]=[];
  const result=(status:MissionRun["status"],record?:MissionRecord):MissionRun=>({mission:o.id,status,receipts,gaps,outputs,refused,
    tasks:Object.fromEntries(o.tasks.map(t=>[t.id,record?.tasks[t.id]?.status??"queued"]))});
  // A worker that should be there but no longer matches its record is not a gap. Stop until it is healed.
  const drifted=o.workers.rejected.filter(r=>!["off","stopped"].includes(r.reason)&&o.tasks.some(t=>workerBlueprint(r.id)?.taskKinds.includes(t.taskKind)));
  if(drifted.length){for(const r of drifted)refused.push({worker:r.id,sourceSha256:"",reason:"drift:"+r.reason});return result("blocked");}
  if(!tasks.length)return result(o.tasks.length?"blocked":"complete");
  // A missing capability leaves its task out; what depended on it uses the trusted default and is recorded as a gap.
  const plan:MissionPlan={id:o.id,title:o.title,goal:o.goal,executionPreference:"local",tasks:tasks.map(t=>{
    const dependsOn=t.dependsOn.filter(d=>chosen.has(d));
    return {id:t.id,title:t.title,taskKind:t.taskKind,effect:"local" as const,dependsOn,...(dependsOn.length?{textFrom:dependsOn[0]}:{input:{text:"factory state"}})};
  })};
  validateMissionPlan(plan);
  // No person approves each round, so none is named. The standing scope is proposal 0003.
  const missions:Record<string,MissionRecord>={[o.id]:{plan,revision:1,createdAt:o.at,createdBy:"proposal:0003",paused:false,resolvedGates:{},
    tasks:Object.fromEntries(plan.tasks.map(t=>[t.id,{spec:t,status:"queued" as const}]))}};
  const actor={kind:"system" as const,id:"system:mission-runner"},record=()=>missions[o.id];
  const left=[...tasks];
  while(left.length){
    const i=left.findIndex(t=>record().plan.tasks.find(x=>x.id===t.id)!.dependsOn.every(d=>record().tasks[d].status==="done"));
    // Whatever waits for a failed task stays queued. It never runs on a guess.
    if(i<0)break;
    const [t]=left.splice(i,1),w=chosen.get(t.id)!,inputs=t.inputs(outputs),inputSha256=sha256(canonical(inputs)),runId="r-"+sha256(o.run+o.id+t.id).slice(0,24);
    applyMissionEvent(missions,{type:"task.started",missionId:o.id,taskId:t.id,run:{runId,workerId:w.id,workerVersion:w.version,adapterId:"isolated-factory",inputHash:inputSha256,startedAt:o.at,verification:"not-evaluated"}},actor,o.at);
    let answers:unknown[]=[],reason:string|null=null;
    if(!inputs.length||inputs.length>20)reason="input:count";
    for(const v of inputs)reason??=(p=>p&&"input:"+p)(w.inputProblem(v));
    // A bad question is this process's mistake, not the worker's.
    const mine=reason!==null;
    if(!reason){
      const ran=await runner(w.code,structuredClone(inputs));
      if(ran.status==="unavailable")throw new Error("sandbox unavailable: "+ran.reason);
      if(ran.status==="failed")reason="run:"+ran.reason;
      else if(ran.observations.length!==inputs.length||ran.observations.some(x=>x.kind!=="value"))reason="run:no-value";
      else{
        answers=ran.observations.map(x=>(x as {value:unknown}).value);
        for(const v of answers)reason??=(p=>p&&"output:"+p)(w.outputProblem(v));
        if(!reason&&!t.verify(inputs,answers))reason="output:refused-by-check";
      }
    }
    const kept=reason?.startsWith("output:refused")||!reason?answers:[],outputSha256=sha256(canonical(kept));
    receipts.push({id:o.run+":"+o.id+":"+t.id,mission:o.id,task:t.id,taskKind:t.taskKind,worker:w.id,version:w.version,origin:w.origin,sourceSha256:w.sourceSha256,contractSha256:w.contractSha256,attestation:w.attestation,
      inputs,outputs:kept,inputSha256,outputSha256,check:t.check,result:reason?"refused":"accepted",reason});
    applyMissionEvent(missions,reason?{type:"task.failed",missionId:o.id,taskId:t.id,runId,finishedAt:o.at,elapsedMs:0,errorCode:mine?"adapter-error":"output-invalid"}
      :{type:"task.completed",missionId:o.id,taskId:t.id,runId,finishedAt:o.at,elapsedMs:0,output:{results:answers},outputHash:outputSha256},actor,o.at);
    if(reason){if(!mine)refused.push({worker:w.id,sourceSha256:w.sourceSha256,reason});}else outputs.set(t.id,answers);
  }
  return result(Object.values(record().tasks).every(t=>t.status==="done")?"complete":"blocked",record());
}

/** One immutable file per round. Each names the hash of the one before it. */
export type Bundle={format:"eaiwork-factory-receipts-v1";seq:number;run:string;commit:string;at:string;prev:string;workerHead:string;receipts:Receipt[];gaps:Gap[];decisions:Record<string,unknown>;hash:string};
export const bundleHash=(b:Omit<Bundle,"hash">|Bundle)=>{const {hash:_,...rest}=b as Bundle;return sha256(canonical(rest));};
export function readBundles(texts:readonly string[]):Bundle[]{
  const ids=new Set<string>(),runs=new Set<string>();let prev="0".repeat(64);
  return texts.map((text,i)=>{
    const bad=(why:string):never=>{throw new Error("factory receipts "+(i+1)+": "+why)};
    let b:Bundle;try{b=JSON.parse(text);}catch{return bad("unreadable");}
    if(b.format!=="eaiwork-factory-receipts-v1"||b.seq!==i+1||b.prev!==prev||b.hash!==bundleHash(b))bad("broken chain");
    if(runs.has(b.run))bad("duplicate round");runs.add(b.run);
    for(const r of b.receipts){
      if(ids.has(r.id)||!r.id.startsWith(b.run+":"))bad("duplicate or foreign receipt");ids.add(r.id);
      if(r.inputSha256!==sha256(canonical(r.inputs))||r.outputSha256!==sha256(canonical(r.outputs)))bad("receipt differs from its data");
      if((r.result==="accepted")!==(r.reason===null))bad("result");
    }
    prev=b.hash;return b;
  });
}
