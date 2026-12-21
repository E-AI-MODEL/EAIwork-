/** Deliberately small candidate factory: no network, credentials, subprocess or runtime registration. */
import {deepStrictEqual,throws} from "node:assert/strict";
import {createHash,createPublicKey} from "node:crypto";
import {lstat,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {persistWorkerProof,verifyWorkerBundle,type WorkerIssuer} from "./worker-certificate.ts";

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
} as const;
type Operation=keyof typeof operations;
const version="0.1.0",suite="candidate-batch-fixed-fixtures-v1";
const workerIds=()=>Object.keys(operations).flatMap(op=>Array.from({length:10},(_,i)=>({op:op as Operation,n:i+1,id:"batch-"+op+"-"+(i+1)})));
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
const reviewVectors=[[" 🌿","a","","ö".repeat(12)],Array.from({length:28},(_,i)=>String.fromCodePoint(65+i).repeat(i+1))];
/** Expected results via a separate reference implementation, not evaluation of the emitted expression. */
function reference(op:Operation,n:number,items:string[]){
  const out:string[]=[];
  let batch:string[]=[];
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

export async function buildCandidateBatch(root:string,issuer:WorkerIssuer){
  if(!issuer)throw new Error("batch requires a certificate issuer");
  const target=resolve(root);
  await mkdir(target,{mode:0o700});
  const candidates=[];
  for(const item of workerIds()){
    const m=material(item),dir=join(target,item.id),file=join(dir,"worker.ts");
    await mkdir(dir,{mode:0o700});
    await writeFile(file,m.source,{flag:"wx",mode:0o600});
    const count=await checkLocal(file,item,builderVectors);
    if(await readRegular(file)!==m.source)throw new Error("source changed during build");
    const tests={passed:count,total:count};
    await persistWorkerProof(dir,m.contract,m.source,{suite,sourceSha256:m.hash,...tests},issuer);
    const manifest={status:"candidate-tested",suite,sourceSha256:m.hash,tests};
    await writeFile(join(dir,"manifest.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx",mode:0o600});
    candidates.push({id:item.id,version,phase:m.contract.phase,task:m.contract.taskKinds[0],sourceSha256:m.hash});
  }
  await writeFile(join(target,"index.json"),JSON.stringify({candidates,admitted:0},null,2)+"\n",{flag:"wx",mode:0o600});
  return {built:candidates.length,admitted:0};
}

export async function reviewCandidateBatch(root:string,issuer:string,publicPem:string){
  const publicKey=createPublicKey(publicPem);
  const target=resolve(root),expected=workerIds();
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
      const builderChecks=builderVectors.length+2;
      deepStrictEqual(JSON.parse(await readRegular(join(dir,"manifest.json"))),
        {status:"candidate-tested",suite,sourceSha256:m.hash,tests:{passed:builderChecks,total:builderChecks}});
      await verifyWorkerBundle(dir,issuer,publicKey);
      // Verify the exact submitted bytes against the trusted generator, then run only regenerated code.
      const trusted=join(temp,item.id+".ts");
      await writeFile(trusted,m.source,{flag:"wx",mode:0o600});
      await checkLocal(trusted,item,reviewVectors);
      candidates.push({id:item.id,version,phase:m.contract.phase,task:m.contract.taskKinds[0],sourceSha256:m.hash});
    }
    deepStrictEqual(recorded,{candidates,admitted:0});
    return {checked:candidates.length,families:Object.keys(operations).length,admitted:0};
  }finally{await rm(temp,{recursive:true,force:true});}
}
