/** Break code on purpose and count which faults a set of inputs notices. Shared by builder and gate. */
import {canonical} from "./build-contract.ts";
import {mutants} from "./mutants.ts";
import type {Observation,RunCandidate} from "./isolated-candidate.ts";

export const FAULT_LIMITS=Object.freeze({minMutants:3,minKilled:0.8});
export type FaultReport=
  | {status:"unavailable";reason:string}
  | {status:"checked";tried:number;noticed:number;
      /** Lines of the checked code where a fault changed nothing. */
      quiet:string[];
      /** Per fault that ran: the inputs that gave another answer. */
      detectedBy:number[][]};
const lineAt=(source:string,fault:string)=>{
  let i=0;while(i<source.length&&source[i]===fault[i])i++;
  return source.slice(source.lastIndexOf("\n",i-1)+1,source.indexOf("\n",i)<0?source.length:source.indexOf("\n",i)).trim();
};
export async function checkFaults(source:string,inputs:readonly unknown[],baseline:readonly Observation[],run:RunCandidate):Promise<FaultReport>{
  const right=baseline.map(o=>canonical(o)),detectedBy:number[][]=[],quiet=new Set<string>();
  for(const fault of mutants(source)){
    const result=await run(fault,[...inputs]);
    if(result.status==="unavailable")return {status:"unavailable",reason:result.reason};
    // Code that no longer loads shows nothing about the inputs.
    if(result.status==="failed"&&result.reason==="load")continue;
    // A fault that never ends or answers nothing is noticed by every input.
    const hits=result.status==="failed"?inputs.map((_,i)=>i):result.observations.flatMap((o,i)=>canonical(o)===right[i]?[]:[i]);
    detectedBy.push(hits);if(!hits.length)quiet.add(lineAt(source,fault));
  }
  return {status:"checked",tried:detectedBy.length,noticed:detectedBy.filter(h=>h.length).length,quiet:[...quiet],detectedBy};
}
export const enoughFaults=(r:{tried:number;noticed:number})=>r.tried>=FAULT_LIMITS.minMutants&&r.noticed/r.tried>=FAULT_LIMITS.minKilled;

/** Smallest useful set first: always take the input that notices most faults not yet noticed. */
export function pickInputs(count:number,total:number,detectedBy:readonly number[][]):number[]{
  const open=new Set(detectedBy.map((_,i)=>i)),chosen:number[]=[];
  while(chosen.length<Math.min(count,total)){
    let best=-1,score=0;
    for(let i=0;i<total;i++){
      if(chosen.includes(i))continue;
      const s=[...open].filter(f=>detectedBy[f].includes(i)).length;
      if(s>score){best=i;score=s;}
    }
    if(best<0){best=Array.from({length:total},(_,i)=>i).find(i=>!chosen.includes(i))!;}
    chosen.push(best);for(const f of [...open])if(detectedBy[f].includes(best))open.delete(f);
  }
  return chosen.sort((a,b)=>a-b);
}
