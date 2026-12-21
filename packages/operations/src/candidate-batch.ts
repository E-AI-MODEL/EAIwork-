/** Deliberately small candidate factory: no network, credentials, subprocess or runtime registration. */
import {deepStrictEqual,throws} from "node:assert/strict";
import {createHash,createPublicKey} from "node:crypto";
import {lstat,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {persistWorkerProof,verifyWorkerBundle,type WorkerIssuer} from "./worker-certificate.ts";
import {planCandidateWork,selectCandidateStep,checkCandidateHandoff,type CandidatePlan,type CandidateProof,type CandidateReceipt} from "./candidate-hierarchy.ts";
import {validateMissionPlan} from "./missions.ts";

const operations={
  "first": {phase:"zoeken",task:"source-sample",expr:"items.slice(0,n)"},
  "last": {phase:"zoeken",task:"source-sample",expr:"items.slice(-n)"},
  "min-size": {phase:"analyseren",task:"data-quality",expr:"items.filter(x=>x.length>=n)"},
  "max-size": {phase:"analyseren",task:"data-quality",expr:"items.filter(x=>x.length<=n)"},
  "trim-front": {phase:"uitvoeren",task:"text-prep",expr:"items.map(x=>x.slice(n))"},
  "trim-end": {phase:"uitvoeren",task:"text-prep",expr:"items.map(x=>x.slice(0,Math.max(0,x.length-n)))"},
  "over-limit": {phase:"controleren",task:"length-review",expr:"items.flatMap((x,i)=>x.length>n?[String(i)]:[])"},
  "under-limit": {phase:"controleren",task:"length-review",expr:"items.flatMap((x,i)=>x.length<n?[String(i)]:[])"},
  "stride": {phase:"plannen",task:"work-sample",expr:"items.filter((_,i)=>i%n===0)"},
  "batch-lines": {phase:"samenvoegen",task:"result-integrate",expr:"items.flatMap((_,i)=>i%n===0?[items.slice(i,i+n).join('\\n')]:[])"},
  "occurrence-cap": {phase:"analyseren",task:"source-dedupe",expr:"items.filter((x,i)=>items.slice(0,i+1).filter(y=>y===x).length<=n)"},
  "prefix-keys": {phase:"plannen",task:"partition-keys",expr:"[...new Set(items.map(x=>x.slice(0,n)))]"},
  "suffix-keys": {phase:"zoeken",task:"source-key-group",expr:"[...new Set(items.map(x=>x.slice(-n)))]"},
  "common-values": {phase:"controleren",task:"frequency-review",expr:"[...new Set(items)].filter(x=>items.filter(y=>x===y).length>=n)"},
  "rare-values": {phase:"analyseren",task:"frequency-review",expr:"[...new Set(items)].filter(x=>items.filter(y=>x===y).length<=n)"},
  "many-words": {phase:"controleren",task:"word-count-review",expr:"items.filter(x=>x.trim()&&x.trim().split(/\\s+/u).length>=n)"},
  "rotate-order": {phase:"plannen",task:"work-queue-rotate",expr:"items.length?[...items.slice(n%items.length),...items.slice(0,n%items.length)]:[]"},
  "length-buckets": {phase:"analyseren",task:"length-distribution",expr:"items.map(x=>String(Math.floor(x.length/n)*n))"},
  "number-items": {phase:"samenvoegen",task:"numbered-handoff",expr:"items.map((x,i)=>String(i+n)+': '+x)"},
  "clamp-items": {phase:"uitvoeren",task:"bounded-preview",expr:"items.map(x=>x.slice(0,n))"},
} as const;
type Operation=keyof typeof operations;
const version="0.1.0",suite="candidate-batch-fixed-fixtures-v1";
const families=[
  ["first","last","min-size","max-size","trim-front","trim-end","over-limit","under-limit","stride","batch-lines"],
  ["occurrence-cap","prefix-keys","suffix-keys","common-values","rare-values","many-words","rotate-order","length-buckets","number-items","clamp-items"],
] as const;
export const BATCH_COHORTS=families.length;
const workerIds=(cohort=0)=>{
  if(!Number.isInteger(cohort)||cohort<0||cohort>=BATCH_COHORTS)throw new Error("invalid batch cohort");
  return families[cohort].flatMap(op=>Array.from({length:10},(_,i)=>{
    const n=1+i;
    return {op:op as Operation,n,id:"batch-"+op+"-"+n};
  }));
};
const arraySchema=(maxLength:number)=>({type:"object",additionalProperties:false,required:["items"],properties:{
  items:{type:"array",maxItems:100,items:{type:"string",maxLength}},
}});
function material(item:ReturnType<typeof workerIds>[number]){
  const o=operations[item.op];
  const source=[
    "// Generated from a closed, deterministic EAIwork batch profile.",
    "export function run(input:unknown):{items:string[]}{",
    "  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||!Object.hasOwn(input,'items'))throw new TypeError('invalid batch input');",
    "  const {items}=input as {items:string[]};",
    "  if(!Array.isArray(items)||items.length>100||[...items].some(x=>typeof x!=='string'||x.length>500))throw new TypeError('invalid batch input');",
    "  const n="+item.n+";",
    "  return {items:"+o.expr+"};",
    "}","",
  ].join("\n");
  const contract={id:item.id,version,name:item.op+" / "+item.n,specialization:"One bounded list operation",
    operation:item.op,limit:item.n,phase:o.phase,taskKinds:[o.task],
    inputSchema:arraySchema(500),outputSchema:arraySchema(5009),tools:[],requestedPermissions:[],
    modelPolicy:{preferred:"deterministic"},testSuite:suite,stopConditions:["invalid-input","fixture-failed","source-drift"]};
  return {source,contract,hash:createHash("sha256").update(source).digest("hex")};
}
const builderVectors=[[],["", "x", "abcdef"],Array.from({length:23},(_,i)=>String(i).repeat(i))];
const extendedVectors=[Array.from({length:18},(_,i)=>i<11?"one two three four five six seven eight nine ten eleven twelve":i<15?"same":"z"+i),["about","above","out","boat","", "same","same"]];
const selectVectors=(v:string[][],op:Operation)=>families[1].some(x=>x===op)?[...v,...extendedVectors]:v;
const reviewVectors=[[" 🌿","a","","ö".repeat(12)],Array.from({length:28},(_,i)=>String.fromCodePoint(65+i).repeat(i+1))];
/** Expected results via a separate reference implementation, not evaluation of the emitted expression. */
function reference(op:Operation,n:number,items:string[]){
  const out:string[]=[];
  let batch:string[]=[];
  const seen=new Set<string>(),count=new Map<string,number>();
  for(const entry of items)count.set(entry,(count.get(entry)??0)+1);
  for(let i=0;i<items.length;i++){
    const x=items[i];
    switch(op){
      case "first":if(i<n)out.push(x);break;
      case "last":if(i+n>=items.length)out.push(x);break;
      case "min-size":if(x.length>=n)out.push(x);break;
      case "max-size":if(x.length<=n)out.push(x);break;
      case "trim-front":out.push(x.substring(n));break;
      case "trim-end":out.push(x.substring(0,x.length-n));break;
      case "over-limit":if(x.length>n)out.push(i.toString());break;
      case "under-limit":if(x.length<n)out.push(i.toString());break;
      case "stride":if(i===0||i/n===Math.floor(i/n))out.push(x);break;
      case "occurrence-cap":
        if(items.slice(0,i).reduce((a,v)=>a+Number(v===x),0)<n)out.push(x);break;
      case "prefix-keys":{
        const a=x.substring(0,n);if(!seen.has(a)){seen.add(a);out.push(a);}break;}
      case "suffix-keys":{
        const a=x.substring(Math.max(0,x.length-n));if(!seen.has(a)){seen.add(a);out.push(a);}break;}
      case "common-values":if(!seen.has(x)){seen.add(x);if(count.get(x)!>=n)out.push(x);}break;
      case "rare-values":if(!seen.has(x)){seen.add(x);if(count.get(x)!<=n)out.push(x);}break;
      case "many-words":if((x.trim().match(/\S+/gu)??[]).length>=n)out.push(x);break;
      case "rotate-order":out.push(items[(i+n)%items.length]);break;
      case "length-buckets":out.push((x.length-x.length%n).toString());break;
      case "number-items":out.push((i+n)+": "+x);break;
      case "clamp-items":out.push(x.substring(0,n));break;
      case "batch-lines":
        batch.push(x);
        if(batch.length===n||i===items.length-1){out.push(batch.join("\n"));batch=[];}
    }
  }
  return {items:out};
}
async function checkLocal(path:string,item:ReturnType<typeof workerIds>[number],vectors:string[][]){
  const {run}=await import(pathToFileURL(path).href);
  for(const items of vectors)deepStrictEqual(run({items}),reference(item.op,item.n,items));
  throws(()=>run({items:["ok",2]}),/invalid batch input/);
  throws(()=>run({items:Array.from({length:101},()=>"a")}),/invalid batch input/);
  return vectors.length+2;
}
async function readRegular(path:string,limit=16384){
  const info=await lstat(path);
  if(!info.isFile()||info.size>limit)throw new Error("invalid batch artifact");
  return readFile(path,"utf8");
}

export async function buildCandidateBatch(root:string,issuer:WorkerIssuer,cohort=0){
  if(!issuer)throw new Error("batch requires a certificate issuer");
  const expected=workerIds(cohort);
  const target=resolve(root);
  await mkdir(target,{mode:0o700});
  const candidates=[];
  for(const item of expected){
    const m=material(item),dir=join(target,item.id),file=join(dir,"worker.ts");
    await mkdir(dir,{mode:0o700});
    await writeFile(file,m.source,{flag:"wx",mode:0o600});
    const count=await checkLocal(file,item,selectVectors(builderVectors,item.op));
    if(await readRegular(file)!==m.source)throw new Error("source changed during build");
    const tests={passed:count,total:count};
    await persistWorkerProof(dir,m.contract,m.source,{suite,sourceSha256:m.hash,...tests},issuer);
    const manifest={status:"candidate-tested",suite,sourceSha256:m.hash,tests};
    await writeFile(join(dir,"manifest.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx",mode:0o600});
    candidates.push({id:item.id,version,phase:m.contract.phase,task:m.contract.taskKinds[0],sourceSha256:m.hash});
  }
  await writeFile(join(target,"index.json"),JSON.stringify({cohort,candidates,admitted:0},null,2)+"\n",{flag:"wx",mode:0o600});
  return {cohort,built:candidates.length,admitted:0};
}

export async function reviewCandidateBatch(root:string,issuer:string,publicPem:string,cohort=0){
  const publicKey=createPublicKey(publicPem);
  const target=resolve(root),expected=workerIds(cohort);
  if(!(await lstat(target)).isDirectory())throw new Error("invalid batch directory");
  deepStrictEqual((await readdir(target)).sort(),["index.json",...expected.map(x=>x.id)].sort());
  const temp=await mkdtemp(join(tmpdir(),"eai-batch-review-"));
  const recorded=JSON.parse(await readRegular(join(target,"index.json"),65536));
  const candidates=[];
  try{
    for(const item of expected){
      const m=material(item),dir=join(target,item.id);
      if(!(await lstat(dir)).isDirectory())throw new Error("invalid candidate directory");
      deepStrictEqual((await readdir(dir)).sort(),["certificate.json","contract.json","manifest.json","worker.ts"]);
      if(await readRegular(join(dir,"worker.ts"))!==m.source)throw new Error("reviewed batch source differs");
      deepStrictEqual(JSON.parse(await readRegular(join(dir,"contract.json"))),m.contract);
      await readRegular(join(dir,"certificate.json"));
      const builderChecks=selectVectors(builderVectors,item.op).length+2;
      deepStrictEqual(JSON.parse(await readRegular(join(dir,"manifest.json"))),
        {status:"candidate-tested",suite,sourceSha256:m.hash,tests:{passed:builderChecks,total:builderChecks}});
      await verifyWorkerBundle(dir,issuer,publicKey);
      // Verify the exact submitted bytes against the trusted generator, then run only regenerated code.
      const trusted=join(temp,item.id+".ts");
      await writeFile(trusted,m.source,{flag:"wx",mode:0o600});
      await checkLocal(trusted,item,selectVectors(reviewVectors,item.op));
      candidates.push({id:item.id,version,phase:m.contract.phase,task:m.contract.taskKinds[0],sourceSha256:m.hash});
    }
    deepStrictEqual(recorded,{cohort,candidates,admitted:0});
    return {cohort,checked:candidates.length,families:families[cohort].length,admitted:0};
  }finally{await rm(temp,{recursive:true,force:true});}
}

const hierarchySuite="candidate-hierarchy-fixtures-v1";
const supervisors=[
  {id:"candidate-mission-planner",entry:"planCandidateWork",checks:3},
  {id:"candidate-phase-dispatcher",entry:"selectCandidateStep",checks:3},
  {id:"candidate-delivery-guard",entry:"checkCandidateHandoff",checks:3},
] as const;
const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
async function runHierarchyFixtures(root:string,issuer:string,publicPem:string,alternate=false){
  const key=createPublicKey(publicPem),temp=await mkdtemp(join(tmpdir(),"eai-hierarchy-"));
  const n=alternate?3:2;
  const task:CandidatePlan["task"]=alternate?"prepare-handoff":"sample-and-check";
  const plan=planCandidateWork(task,n);
  try{
    validateMissionPlan({id:"candidate-hierarchy-proof",title:"Candidate hierarchy proof",goal:"Run and check a bounded local candidate mission",
      executionPreference:"local",tasks:plan.steps.map(s=>({id:s.id,title:s.id,taskKind:s.workerId,dependsOn:s.dependsOn,effect:"local",
        ...(s.dependsOn.length?{textFrom:s.dependsOn[0]}:{input:{text:"test fixture"}})})),
      phases:plan.steps.map(s=>({id:s.phase,title:s.phase,taskIds:[s.id]})),
    });
    deepStrictEqual(plan.steps.map(s=>s.id),alternate?["select","assemble"]:["select","check"]);
    throws(()=>planCandidateWork(task,11),/window/);
    const good=new Map<string,CandidateProof>();
    for(const step of plan.steps){
      const worker=workerIds().find(w=>w.id===step.workerId);
      if(!worker)throw new Error("planned worker is not known");
      const m=material(worker),from=join(root,worker.id);
      if(await readRegular(join(from,"worker.ts"))!==m.source)throw new Error("lower worker changed");
      const proof=await verifyWorkerBundle(from,issuer,key);
      good.set(worker.id,{id:proof.workerId,version:proof.version,sourceSha256:proof.sourceSha256});
      await writeFile(join(temp,worker.id+".ts"),m.source,{flag:"wx",mode:0o600});
    }
    const receipts:CandidateReceipt[]=[];
    const first={items:["aardbei","bes","c","d","e","f","g"]};
    deepStrictEqual(selectCandidateStep(plan,receipts,new Map()),{action:"stop",reason:"worker-proof-missing"});
    let input=first;
    while(receipts.length<plan.steps.length){
      const decision=selectCandidateStep(plan,receipts,good);
      if(decision.action!=="run")throw new Error("planned local action unexpectedly unavailable");
      const {run}=await import(pathToFileURL(join(temp,decision.worker.id+".ts")).href);
      const output=run(input);
      receipts.push({stepId:decision.step.id,worker:decision.worker,inputSha256:digest(input),outputSha256:digest(output)});
      input=output;
    }
    deepStrictEqual(selectCandidateStep(plan,receipts,good),{action:"complete"});
    if(!checkCandidateHandoff(plan,receipts,good,digest(first)))throw new Error("hierarchy handoff rejected real evidence");
    if(checkCandidateHandoff(plan,[receipts[1],receipts[0]],good,digest(first)))throw new Error("hierarchy accepted swapped steps");
    if(checkCandidateHandoff(plan,[receipts[0],{...receipts[1],inputSha256:"0".repeat(64)}],good,digest(first)))
      throw new Error("hierarchy accepted broken dependency");
    deepStrictEqual(input.items,alternate?["aardbei\nd\ng"]:["0","1"]);
    return {task,steps:receipts.map(r=>({stepId:r.stepId,workerId:r.worker.id,input:r.inputSha256,output:r.outputSha256})),admitted:0};
  }finally{await rm(temp,{recursive:true,force:true});}
}
const hierarchySource=()=>readFile(new URL("./candidate-hierarchy.ts",import.meta.url),"utf8");

export async function buildCandidateHierarchy(root:string,control:string,issuer:WorkerIssuer,publicPem:string){
  const proof=await runHierarchyFixtures(root,issuer.id,publicPem);
  const bytes=await hierarchySource(),sourceSha256=createHash("sha256").update(bytes).digest("hex");
  await mkdir(control,{mode:0o700});
  for(const s of supervisors){
    const dir=join(control,s.id);
    await mkdir(dir,{mode:0o700});
    const contract={id:s.id,version,entry:s.entry,scope:"bounded-candidate-supervision",testSuite:hierarchySuite,tools:[],requestedPermissions:[]};
    const tests={passed:s.checks,total:s.checks};
    await writeFile(join(dir,"worker.ts"),bytes,{flag:"wx",mode:0o600});
    await persistWorkerProof(dir,contract,bytes,{suite:hierarchySuite,sourceSha256,...tests},issuer);
    await writeFile(join(dir,"manifest.json"),JSON.stringify({suite:hierarchySuite,sourceSha256,tests,status:"candidate-tested"},null,2)+"\n",{flag:"wx",mode:0o600});
  }
  return {supervisors:supervisors.length,proof};
}

export async function reviewCandidateHierarchy(root:string,control:string,issuer:string,publicPem:string){
  const key=createPublicKey(publicPem), bytes=await hierarchySource();
  deepStrictEqual((await readdir(control)).sort(),supervisors.map(s=>s.id).sort());
  for(const s of supervisors){
    const dir=join(control,s.id);
    if(!(await lstat(dir)).isDirectory()||await readRegular(join(dir,"worker.ts"))!==bytes)
      throw new Error("supervisor code differs from the trusted source");
    const contract=JSON.parse(await readRegular(join(dir,"contract.json")));
    deepStrictEqual(contract,{id:s.id,version,entry:s.entry,scope:"bounded-candidate-supervision",testSuite:hierarchySuite,tools:[],requestedPermissions:[]});
    const manifest=JSON.parse(await readRegular(join(dir,"manifest.json")));
    deepStrictEqual(manifest,{suite:hierarchySuite,sourceSha256:createHash("sha256").update(bytes).digest("hex"),
      tests:{passed:s.checks,total:s.checks},status:"candidate-tested"});
    await readRegular(join(dir,"certificate.json"));
    await verifyWorkerBundle(dir,issuer,key);
  }
  return {supervisors:supervisors.length,proof:await runHierarchyFixtures(root,issuer,publicPem,true)};
}
