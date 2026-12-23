/** Pure supervisors for the signed candidate pilot. These have no execution authority. */
export type CandidatePlan={
  task:"sample-and-check"|"prepare-handoff";
  steps:{id:string;phase:string;workerId:string;dependsOn:string[]}[];
};
export function planCandidateWork(task:CandidatePlan["task"],n:number):CandidatePlan{
  if(!Number.isInteger(n)||n<1||n>10)throw new Error("invalid planning window");
  const steps=task==="sample-and-check"?[
    {id:"select",phase:"zoeken",workerId:"batch-first-"+n,dependsOn:[]},
    {id:"check",phase:"controleren",workerId:"batch-over-limit-"+n,dependsOn:["select"]},
  ]:task==="prepare-handoff"?[
    {id:"select",phase:"plannen",workerId:"batch-stride-"+n,dependsOn:[]},
    {id:"assemble",phase:"samenvoegen",workerId:"batch-batch-lines-"+n,dependsOn:["select"]},
  ]:null;
  if(!steps)throw new Error("unsupported candidate mission");
  return {task,steps};
}

export type CandidateProof={id:string;version:string;sourceSha256:string};
export type CandidateReceipt={
  stepId:string;
  worker:CandidateProof;
  inputSha256:string;
  outputSha256:string;
};

export function selectCandidateStep(plan:CandidatePlan,done:readonly CandidateReceipt[],verified:ReadonlyMap<string,CandidateProof>){
  const remaining=plan.steps.filter(s=>!done.some(d=>d.stepId===s.id));
  if(!remaining.length)return {action:"complete"} as const;
  const step=remaining.find(s=>s.dependsOn.every(id=>done.some(d=>d.stepId===id)));
  if(!step)return {action:"stop",reason:"dependency-unavailable"} as const;
  const worker=verified.get(step.workerId);
  if(!worker||worker.id!==step.workerId||worker.version!=="0.1.0"||!/^[a-f0-9]{64}$/.test(worker.sourceSha256))
    return {action:"stop",reason:"worker-proof-missing"} as const;
  return {action:"run",step,worker} as const;
}

/** Completion is derived from actual receipts and matching proof, not a worker's self-report. */
export function checkCandidateHandoff(plan:CandidatePlan,receipts:readonly CandidateReceipt[],verified:ReadonlyMap<string,CandidateProof>,initialSha256:string){
  const hash=(s:string)=>/^[a-f0-9]{64}$/.test(s);
  if(receipts.length!==plan.steps.length||!hash(initialSha256))return false;
  const accepted=new Map<string,CandidateReceipt>();
  for(const [index,step] of plan.steps.entries()){
    const receipt=receipts[index],trusted=verified.get(step.workerId);
    if(!receipt||receipt.stepId!==step.id||accepted.has(step.id)||!trusted||receipt.worker.id!==trusted.id||
       receipt.worker.version!==trusted.version||receipt.worker.sourceSha256!==trusted.sourceSha256||
       !hash(receipt.outputSha256)||step.dependsOn.length>1)return false;
    const source=step.dependsOn.length?accepted.get(step.dependsOn[0])?.outputSha256:initialSha256;
    if(!source||receipt.inputSha256!==source)return false;
    accepted.set(step.id,receipt);
  }
  return true;
}
