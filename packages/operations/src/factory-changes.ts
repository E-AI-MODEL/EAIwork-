/**
 * One worker is responsible for open changes: land, close or leave them to a person.
 * This file prepares the facts, checks the worker's answer and names what may be touched at all.
 * The worker only sorts. It cannot make a change allowed, and nothing here reads a title or a comment.
 */
import {canonical} from "./build-contract.ts";
import {runFactoryMission,type FactoryTask} from "./factory-execution.ts";
import type {FactoryWorkers} from "./factory-workers.ts";
import type {RunCandidate} from "./isolated-candidate.ts";

/** `missing`: how many of its packages main does not have yet. */
export type Change={id:string;number:number;branch:string;sha:string;allowed:boolean;reason:string|null;roles:string[];missing:string[]};
export type Routes={land:string[];close:string[];hold:string[]};
export const PACKAGE_ROOT="evidence/catalogue-role-factory",PACKAGE_FILES=["certificate.json","contract.json","manifest.json","public.pem","worker.ts"];
const path=/^evidence\/catalogue-role-factory\/([a-z0-9-]+)\/([a-z.]+)$/;

/** Is this one of the factory's own candidate changes, with nothing in it but whole packages and the generated README? */
export function ownPackages(pr:any,files:{filename:string;status:string}[],repo:string):{roles:string[]}|{reason:string}{
  if(pr.user?.login!=="github-actions[bot]"||pr.head?.repo?.full_name!==repo||pr.base?.ref!=="main"||!/^candidate-factory\/tree-[0-9a-f]{40}$/.test(pr.head?.ref??""))return {reason:"not-from-the-factory"};
  if(!files.length||files.length!==pr.changed_files)return {reason:"incomplete-file-list"};
  const seen=new Map<string,string[]>();
  for(const f of files){
    if(f.filename==="README.md"&&f.status==="modified")continue;
    const m=path.exec(f.filename);if(!m||f.status!=="added"||!PACKAGE_FILES.includes(m[2]))return {reason:"other-files"};
    seen.set(m[1],[...seen.get(m[1])??[],m[2]]);
  }
  if(!seen.size||[...seen.values()].some(v=>canonical([...v].sort())!==canonical(PACKAGE_FILES)))return {reason:"incomplete-package"};
  return {roles:[...seen.keys()].sort()};
}
/** The rule the worker is checked against. It also decides while no such worker exists yet. */
export const fixedRoutes=(changes:Change[]):Routes=>({land:changes.filter(c=>c.allowed&&c.missing.length).map(c=>c.id),
  close:changes.filter(c=>c.allowed&&!c.missing.length).map(c=>c.id),hold:changes.filter(c=>!c.allowed).map(c=>c.id)});

export async function routeChanges(o:{changes:Change[];workers:FactoryWorkers;run:string;at:string;runner?:RunCandidate}){
  const task:FactoryTask={id:"route-changes",title:"Decide the next step of every open change",taskKind:"handoff-write",dependsOn:[],check:"every change sorted again by the fixed rule",
    inputs:()=>[{changes:o.changes.map(c=>({id:c.id,allowed:c.allowed,missing:c.missing.length}))}],verify:(_i,[out])=>canonical(out)===canonical(fixedRoutes(o.changes))};
  const mission=await runFactoryMission({...o,id:"factory-changes",title:"Look after open changes",goal:"Leave no finished work behind",tasks:o.changes.length?[task]:[]});
  const answer=mission.outputs.get("route-changes")?.[0] as Routes|undefined,none={land:[],close:[],hold:o.changes.map(c=>c.id)};
  // A missing worker is a gap and the fixed rule goes on. A refused answer changes nothing this round.
  const absent=mission.gaps.length>0&&!mission.refused.length,routes=answer??(absent?fixedRoutes(o.changes):none);
  return {mission,decisions:{...routes,by:answer?mission.receipts[0].worker:absent?"fixed-rule":"nobody",
    reasons:Object.fromEntries(o.changes.filter(c=>c.reason).map(c=>[c.id,c.reason]))}};
}
