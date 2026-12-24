/** Compile only reviewed, deterministic catalogue recipes. No model or user code is executed. */
import {deepStrictEqual,throws} from "node:assert/strict";
import {createHash,type KeyObject} from "node:crypto";
import {copyFile,mkdir,mkdtemp,readdir,readFile,rm,writeFile,lstat} from "node:fs/promises";
import {constants} from "node:fs";
import {dirname,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {workerBlueprint} from "./catalog.ts";
import {persistWorkerProof,verifyWorkerBundle,type WorkerIssuer} from "./worker-certificate.ts";

const version="0.1.0";
const idPattern="^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$";
const id={type:"string",pattern:idPattern};
const arr=(items:object,maxItems:number)=>({type:"array",items,maxItems});
const obj=(properties:Record<string,object>)=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
const num={type:"number",minimum:-1000000000,maximum:1000000000};
type Fixture={input:unknown;output:unknown};
type Recipe={input:object;output:object;body:string;fixtures:Fixture[];bad:unknown};
const recipes:Record<string,Recipe>={
  "dependency-mapper":{
    input:obj({tasks:arr(obj({id,dependsOn:arr(id,100)}),100)}),
    output:obj({order:arr(id,100),blocked:arr(id,100)}),
    body:
    '  const tasks=row(input,["tasks"]).tasks; if(!Array.isArray(tasks)||tasks.length>100) bad();\n'+
    '  const pending=new Map<string,string[]>();\n'+
    '  for(const entry of tasks){const t=row(entry,["id","dependsOn"]);const k=identifier(t.id);if(pending.has(k)||!Array.isArray(t.dependsOn)||t.dependsOn.length>100)bad();const d=t.dependsOn.map(identifier);if(new Set(d).size!==d.length)bad();pending.set(k,d);}\n'+
    '  for(const deps of pending.values())if(deps.some(d=>!pending.has(d)))bad();\n'+
    '  const order:string[]=[];const done=new Set<string>();while(pending.size){const k=[...pending.keys()].sort().find(k=>pending.get(k)!.every(d=>done.has(d)));if(k===undefined)break;done.add(k);order.push(k);pending.delete(k);}return {order,blocked:[...pending.keys()].sort()};',
    fixtures:[{input:{tasks:[{id:"b",dependsOn:["a"]},{id:"a",dependsOn:[]}]},output:{order:["a","b"],blocked:[]}},
      {input:{tasks:[{id:"a",dependsOn:["b"]},{id:"b",dependsOn:["a"]},{id:"c",dependsOn:["b"]}]},output:{order:[],blocked:["a","b","c"]}},
      {input:{tasks:[]},output:{order:[],blocked:[]}}],
    bad:{tasks:[{id:"a",dependsOn:["missing"]}]},
  },
  "source-deduplicator":{
    input:obj({sourceIds:arr(id,200)}),output:obj({unique:arr(id,200),duplicates:arr(id,200)}),
    body:
    '  const values=row(input,["sourceIds"]).sourceIds;if(!Array.isArray(values)||values.length>200)bad();\n'+
    '  const seen=new Set<string>(),duplicates=new Set<string>();for(const i of values){const k=identifier(i);if(seen.has(k))duplicates.add(k);seen.add(k);}return {unique:[...seen],duplicates:[...duplicates]};',
    fixtures:[{input:{sourceIds:["A","a","A","A","a"]},output:{unique:["A","a"],duplicates:["A","a"]}},
      {input:{sourceIds:[]},output:{unique:[],duplicates:[]}},{input:{sourceIds:["one","two"]},output:{unique:["one","two"],duplicates:[]}}],
    bad:{sourceIds:["https://example.org"]},
  },
  "statistics-analyzer":{
    input:obj({values:arr(num,1000)}),
    output:obj({count:{type:"integer"},minimum:{type:["number","null"]},maximum:{type:["number","null"]},mean:{type:["number","null"]}}),
    body:
    '  const values=row(input,["values"]).values;if(!Array.isArray(values)||values.length>1000||[...values].some(v=>typeof v!=="number"||!Number.isFinite(v)||Math.abs(v)>1e9))bad();\n'+
    '  if(!values.length)return {count:0,minimum:null,maximum:null,mean:null};\n'+
    '  return {count:values.length,minimum:Math.min(...values),maximum:Math.max(...values),mean:values.reduce((a,b)=>a+b,0)/values.length};',
    fixtures:[{input:{values:[-2,2,6]},output:{count:3,minimum:-2,maximum:6,mean:2}},
      {input:{values:[]},output:{count:0,minimum:null,maximum:null,mean:null}},
      {input:{values:[2.5]},output:{count:1,minimum:2.5,maximum:2.5,mean:2.5}}],
    bad:{values:[1,"2"]},
  },
  "resource-planner":{
    input:obj({budget:{type:"integer",minimum:0,maximum:100000},tasks:arr(obj({id,cost:{type:"integer",minimum:1,maximum:100000},priority:{type:"integer",minimum:0,maximum:100}}),100)}),
    output:obj({selected:arr(id,100),deferred:arr(id,100),remaining:{type:"integer",minimum:0}}),
    body:
    '  const r=row(input,["budget","tasks"]);if(!Number.isSafeInteger(r.budget)||r.budget<0||r.budget>100000||!Array.isArray(r.tasks)||r.tasks.length>100)bad();\n'+
    '  const tasks=r.tasks.map((x:unknown)=>{const a=row(x,["id","cost","priority"]);const k=identifier(a.id);if(!Number.isSafeInteger(a.cost)||a.cost<1||a.cost>100000||!Number.isSafeInteger(a.priority)||a.priority<0||a.priority>100)bad();return {id:k,cost:a.cost,priority:a.priority};});if(new Set(tasks.map((x:any)=>x.id)).size!==tasks.length)bad();\n'+
    '  tasks.sort((a:any,b:any)=>b.priority-a.priority||(a.id<b.id?-1:a.id>b.id?1:0));const selected:string[]=[],deferred:string[]=[];let remaining=r.budget;for(const t of tasks){if(t.cost<=remaining){selected.push(t.id);remaining-=t.cost;}else deferred.push(t.id);}return {selected,deferred,remaining};',
    fixtures:[{input:{budget:4,tasks:[{id:"low",cost:1,priority:1},{id:"high",cost:3,priority:9},{id:"too-big",cost:5,priority:10}]},output:{selected:["high","low"],deferred:["too-big"],remaining:0}},
      {input:{budget:0,tasks:[]},output:{selected:[],deferred:[],remaining:0}},
      {input:{budget:1,tasks:[{id:"b",cost:1,priority:2},{id:"a",cost:1,priority:2}]},output:{selected:["a"],deferred:["b"],remaining:0}}],
    bad:{budget:1,tasks:[{id:"bad",cost:-1,priority:0}]},
  },
  "consistency-checker":{
    input:obj({records:arr(obj({key:id,value:{type:"string",maxLength:500},source:id}),100)}),
    output:obj({conflicts:arr(obj({key:id,values:arr({type:"string",maxLength:500},100),sources:arr(id,100)}),100)}),
    body:
    '  const r=row(input,["records"]);if(!Array.isArray(r.records)||r.records.length>100)bad();const values=new Map<string,Map<string,Set<string>>>();\n'+
    '  for(const entry of r.records){const a=row(entry,["key","value","source"]);const k=identifier(a.key),s=identifier(a.source);if(typeof a.value!=="string"||a.value.length>500)bad();const v=values.get(k)??new Map<string,Set<string>>();const sources=v.get(a.value)??new Set<string>();sources.add(s);v.set(a.value,sources);values.set(k,v);}\n'+
    '  const conflicts=[];for(const [key,v] of [...values].sort(([a],[b])=>a<b?-1:a>b?1:0)){if(v.size>1)conflicts.push({key,values:[...v.keys()].sort(),sources:[...new Set([...v.values()].flatMap(x=>[...x]))].sort()});}return {conflicts};',
    fixtures:[{input:{records:[{key:"deadline",value:"day-1",source:"a"},{key:"deadline",value:"day-2",source:"b"}]},output:{conflicts:[{key:"deadline",values:["day-1","day-2"],sources:["a","b"]}]}},
      {input:{records:[{key:"a",value:"same",source:"a"},{key:"a",value:"same",source:"b"}]},output:{conflicts:[]}},
      {input:{records:[]},output:{conflicts:[]}}],
    bad:{records:[{key:"bad",value:1,source:"a"}]},
  },
  "risk-planner":{
    input:obj({actions:arr(obj({id,effect:{enum:["local","external","destructive"]},approved:{type:"boolean"}}),100)}),
    output:obj({localCandidates:arr(id,100),needsDecision:arr(id,100),blocked:arr(id,100)}),
    body:
    '  const a=row(input,["actions"]).actions;if(!Array.isArray(a)||a.length>100)bad();const seen=new Set<string>(),localCandidates:string[]=[],needsDecision:string[]=[],blocked:string[]=[];\n'+
    '  for(const entry of a){const r=row(entry,["id","effect","approved"]);const k=identifier(r.id);if(seen.has(k)||!["local","external","destructive"].includes(r.effect)||typeof r.approved!=="boolean")bad();seen.add(k);if(r.effect==="destructive"||r.effect==="external"&&!r.approved)blocked.push(k);else if(r.effect==="external")needsDecision.push(k);else localCandidates.push(k);}return {localCandidates,needsDecision,blocked};',
    fixtures:[{input:{actions:[{id:"local",effect:"local",approved:false},{id:"external",effect:"external",approved:false},{id:"delete",effect:"destructive",approved:true}]},output:{localCandidates:["local"],needsDecision:[],blocked:["external","delete"]}},
      {input:{actions:[{id:"send",effect:"external",approved:true}]},output:{localCandidates:[],needsDecision:["send"],blocked:[]}},
      {input:{actions:[]},output:{localCandidates:[],needsDecision:[],blocked:[]}}],
    bad:{actions:[{id:"x",effect:"unknown",approved:true}]},
  },
  "task-decomposer":{
    input:obj({roles:arr(obj({id,dependsOn:arr(id,20)}),20)}),
    output:obj({tasks:arr(obj({id,dependsOn:arr(id,20)}),60)}),
    body:
    '  const a=row(input,["roles"]).roles;if(!Array.isArray(a)||a.length>20)bad();const seen=new Set<string>();const roles=[];\n'+
    '  for(const entry of a){const r=row(entry,["id","dependsOn"]),k=identifier(r.id);if(k.length>65||k.includes(":")||seen.has(k)||!Array.isArray(r.dependsOn)||r.dependsOn.length>20)bad();seen.add(k);const d=r.dependsOn.map(identifier);if(new Set(d).size!==d.length)bad();roles.push({id:k,dependsOn:d});}\n'+
    '  const tasks=[];for(const r of roles){if(r.dependsOn.some(d=>!seen.has(d)))bad();tasks.push({id:r.id+":build",dependsOn:r.dependsOn.map(d=>d+":review")},{id:r.id+":review",dependsOn:[r.id+":build"]});}return {tasks};',
    fixtures:[{input:{roles:[{id:"b",dependsOn:["a"]},{id:"a",dependsOn:[]}]},output:{tasks:[{id:"b:build",dependsOn:["a:review"]},{id:"b:review",dependsOn:["b:build"]},{id:"a:build",dependsOn:[]},{id:"a:review",dependsOn:["a:build"]}]}},
      {input:{roles:[]},output:{tasks:[]}},{input:{roles:[{id:"one",dependsOn:[]}]},output:{tasks:[{id:"one:build",dependsOn:[]},{id:"one:review",dependsOn:["one:build"]}]}}],
    bad:{roles:[{id:"a",dependsOn:["missing"]}]},
  },
  "provenance-reporter":{
    input:obj({required:arr(id,20),receipts:arr(obj({role:id,sourceSha256:{type:"string",pattern:"^[0-9a-f]{64}$"},inputSha256:{type:"string",pattern:"^[0-9a-f]{64}$"},outputSha256:{type:"string",pattern:"^[0-9a-f]{64}$"}}),20)}),
    output:obj({complete:{type:"boolean"},missing:arr(id,20),recorded:arr(id,20)}),
    body:
    '  const r=row(input,["required","receipts"]);if(!Array.isArray(r.required)||!Array.isArray(r.receipts)||r.required.length>20||r.receipts.length>20)bad();const required=r.required.map(identifier);if(new Set(required).size!==required.length)bad();const seen=new Set<string>();\n'+
    '  for(const entry of r.receipts){const x=row(entry,["role","sourceSha256","inputSha256","outputSha256"]),k=identifier(x.role);if(seen.has(k)||!required.includes(k)||[x.sourceSha256,x.inputSha256,x.outputSha256].some(v=>typeof v!=="string"||! /^[0-9a-f]{64}$/.test(v)))bad();seen.add(k);}const missing=required.filter(k=>!seen.has(k));return {complete:missing.length===0,missing,recorded:required.filter(k=>seen.has(k))};',
    fixtures:[{input:{required:["a"],receipts:[{role:"a",sourceSha256:"a".repeat(64),inputSha256:"b".repeat(64),outputSha256:"c".repeat(64)}]},output:{complete:true,missing:[],recorded:["a"]}},
      {input:{required:["a"],receipts:[]},output:{complete:false,missing:["a"],recorded:[]}},{input:{required:[],receipts:[]},output:{complete:true,missing:[],recorded:[]}}],
    bad:{required:["a"],receipts:[{role:"a",sourceSha256:"bad",inputSha256:"b".repeat(64),outputSha256:"c".repeat(64)}]},
  },
  "phase-planner":{
    input:obj({tasks:arr(obj({id,dependsOn:arr(id,100)}),100)}),
    output:obj({phases:arr(arr(id,100),100),blocked:arr(id,100)}),
    body:
    '  const a=row(input,["tasks"]).tasks;if(!Array.isArray(a)||a.length>100)bad();const graph=new Map<string,string[]>();\n'+
    '  for(const entry of a){const r=row(entry,["id","dependsOn"]),k=identifier(r.id);if(graph.has(k)||!Array.isArray(r.dependsOn)||r.dependsOn.length>100)bad();const deps=r.dependsOn.map(identifier);if(new Set(deps).size!==deps.length)bad();graph.set(k,deps);}for(const deps of graph.values())if(deps.some(d=>!graph.has(d)))bad();\n'+
    '  const phases:string[][]=[],done=new Set<string>(),pending=new Set(graph.keys());while(pending.size){const phase=[...pending].filter(k=>graph.get(k)!.every(d=>done.has(d))).sort();if(!phase.length)break;phases.push(phase);for(const k of phase){done.add(k);pending.delete(k);}}return {phases,blocked:[...pending].sort()};',
    fixtures:[{input:{tasks:[{id:"c",dependsOn:["a","b"]},{id:"b",dependsOn:[]},{id:"a",dependsOn:[]}]},output:{phases:[["a","b"],["c"]],blocked:[]}},
      {input:{tasks:[{id:"a",dependsOn:[]},{id:"b",dependsOn:["c"]},{id:"c",dependsOn:["b"]},{id:"d",dependsOn:["b"]}]},output:{phases:[["a"]],blocked:["b","c","d"]}},
      {input:{tasks:[]},output:{phases:[],blocked:[]}}],
    bad:{tasks:[{id:"a",dependsOn:["missing"]}]},
  },
};

// Trusted catalogue specifications are composed at build time from reviewed pure operations.
// No issue, repository text, model output or remote instruction may select arbitrary code.
const primitive={
  "read-source-record":'  const r=row(input,["sourceId","revision"]);const sourceId=identifier(r.sourceId),revision=identifier(r.revision);',
  "bind-source-revision":'  return {sourceId,revision,qualified:JSON.stringify([sourceId,revision])};',
  "read-delivery-record":'  const r=row(input,["required","delivered"]);const check=(x:unknown)=>{if(!Array.isArray(x)||x.length>100)bad();const ids=x.map(identifier);if(ids.length!==new Set(ids).size)bad();return ids;};const required=check(r.required),delivered=check(r.delivered);',
  "compare-delivery-ids":'  const actual=new Set(delivered),wanted=new Set(required);const missing=required.filter(x=>!actual.has(x));const extra=delivered.filter(x=>!wanted.has(x));return {matches:missing.length===0&&extra.length===0,missing,extra};',
} as const;
type Step=keyof typeof primitive;
const compose=(steps:Step[],spec:Omit<Recipe,"body">):Recipe=>({...spec,body:steps.map(s=>primitive[s]).join("\n")});
const composable:Readonly<Record<string,Recipe>>=Object.freeze({
  "source-versioner":compose(["read-source-record","bind-source-revision"],{
    input:obj({sourceId:id,revision:id}),output:obj({sourceId:id,revision:id,qualified:{type:"string"}}),
    fixtures:[
      {input:{sourceId:"duo",revision:"2026-01"},output:{sourceId:"duo",revision:"2026-01",qualified:'["duo","2026-01"]'}},
      {input:{sourceId:"a:b",revision:"c"},output:{sourceId:"a:b",revision:"c",qualified:'["a:b","c"]'}},
      {input:{sourceId:"a",revision:"b:c"},output:{sourceId:"a",revision:"b:c",qualified:'["a","b:c"]'}},
    ],
    bad:{sourceId:"duo"},
  }),
  "delivery-check":compose(["read-delivery-record","compare-delivery-ids"],{
    input:obj({required:arr(id,100),delivered:arr(id,100)}),
    output:obj({matches:{type:"boolean"},missing:arr(id,100),extra:arr(id,100)}),
    fixtures:[
      {input:{required:["a","b"],delivered:["b","a"]},output:{matches:true,missing:[],extra:[]}},
      {input:{required:["a"],delivered:["b"]},output:{matches:false,missing:["a"],extra:["b"]}},
      {input:{required:[],delivered:[]},output:{matches:true,missing:[],extra:[]}},
    ],
    bad:{required:["a","a"],delivered:["a"]},
  }),
});
export const legacyCatalogueRecipeIds=()=>["dependency-mapper","source-deduplicator","statistics-analyzer","source-versioner","delivery-check"];
const expandable=(role:string)=>Object.hasOwn(composable,role);
const recipeFor=(role:string)=>expandable(role)?composable[role]:recipes[role];

export const catalogueRecipeIds=()=>[...Object.keys(recipes),...Object.keys(composable)];
export const hasCatalogueRecipe=(role:string)=>Object.hasOwn(recipes,role)||expandable(role);
function compile(recipe:Recipe){
  return [
    "// Generated from a reviewed EAIwork recipe. No imports or side effects.",
    "const bad=():never=>{throw new TypeError('invalid catalogue input');};",
    "function row(x:unknown,keys:string[]):Record<string,any>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))bad();return x as Record<string,any>;}",
    "function identifier(x:unknown):string{if(typeof x!=='string'||!"+new RegExp(idPattern).toString()+".test(x))bad();return x as string;}",
    "export function run(input:unknown){",recipe.body,"}","",
  ].join("\n");
}

/** Source and contract pinned to the checked-out recipe, not to an uploaded manifest. */
export function reviewedCatalogueMaterial(role:string){
  if(!hasCatalogueRecipe(role))throw new Error("no reviewed recipe for this role");
  const bp=workerBlueprint(role);
  if(!bp)throw new Error("recipe lacks a catalog role");
  const recipe=recipeFor(role),suite="catalogue-"+role+"-v1";
  const contract=(()=>{
    return {id:role,version,name:bp.name,specialization:bp.specialization,taskKinds:[...bp.taskKinds],
      inputSchema:recipe.input,outputSchema:recipe.output,tools:[],requestedPermissions:[],
      modelPolicy:{preferred:"deterministic"},testSuite:suite,stopConditions:["invalid-input","fixture-failed","source-drift"]};
  })();
  return {source:compile(recipe),contract,suite,total:recipe.fixtures.length+1};
}

export async function buildCatalogueWorker(role:string,outDir:string,issuer?:WorkerIssuer){
  if(!hasCatalogueRecipe(role))throw new Error("no reviewed recipe for this role");
  const bp=workerBlueprint(role);
  if(!bp)throw new Error("recipe lacks a catalog role");
  const recipe=recipeFor(role), source=compile(recipe);
  const target=resolve(outDir);
  if(await lstat(target).then(()=>true,(e:any)=>{if(e.code==="ENOENT")return false;throw e;}))
    throw new Error("candidate destination already exists");
  const temp=await mkdtemp(join(dirname(target),".eai-catalogue-"));
  const file=join(temp,"worker.ts"), suite="catalogue-"+role+"-v1";
  try{
    await writeFile(file,source,{encoding:"utf8",flag:"wx",mode:0o600});
    const built=await import(pathToFileURL(file).href);
    for(const f of recipe.fixtures)deepStrictEqual(built.run(structuredClone(f.input)),f.output);
    throws(()=>built.run(recipe.bad),/invalid catalogue input/);
    const bytes=await readFile(file,"utf8");
    if(bytes!==source)throw new Error("worker changed during fixture tests");
    const sourceSha256=createHash("sha256").update(bytes).digest("hex");
    const tests={passed:recipe.fixtures.length+1,total:recipe.fixtures.length+1};
    const contract=reviewedCatalogueMaterial(role).contract;
    const manifest={role,version,sourceSha256,suite,tests,status:"candidate-tested",requestedPermissions:[]};
    const certification=await persistWorkerProof(temp,contract,bytes,{suite,sourceSha256,...tests},issuer);
    await writeFile(join(temp,"manifest.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx",mode:0o600});
    await mkdir(target,{mode:0o700});
    try{
      for(const name of ["worker.ts","contract.json",...(issuer?["certificate.json"]:[]),"manifest.json"])
        await copyFile(join(temp,name),join(target,name),constants.COPYFILE_EXCL);
    }catch(error){await rm(target,{recursive:true,force:true});throw error;}
    return {...manifest,certification};
  }finally{await rm(temp,{recursive:true,force:true});}
}

const packageNames=["worker.ts","contract.json","certificate.json","manifest.json"] as const;
const isMissing=(e:any)=>e.code==="ENOENT";
async function regularRead(path:string,max:number){
  const found=await lstat(path);
  if(!found.isFile()||found.size>max)throw new Error("invalid stored catalogue file");
  return readFile(path);
}

/** Restore known candidates without accepting changed bytes or enabling a worker. */
/** `previousKey`: the public key of the round before, when every round signs with a key of its own.
 * Healthy packages are then checked with that key and signed again; the reviewed recipe still decides. */
export async function reconcileCatalogueWorkers(previous:string,next:string,issuer:WorkerIssuer,previousKey?:KeyObject){
  if(!issuer)throw new Error("catalogue recovery requires a trusted issuer");
  const source=resolve(previous), target=resolve(next);
  if(source===target)throw new Error("recovery requires a new output directory");
  const old=await lstat(source).catch(e=>{if(isMissing(e))return null;throw e;});
  if(old&&!old.isDirectory())throw new Error("catalogue checkpoint is not a directory");
  const holdPath=join(source,"holds.json");
  const priorHolds=old?await regularRead(holdPath,4096).catch(e=>{if(isMissing(e))return null;throw e;}):null;
  const stored:unknown=priorHolds?JSON.parse(priorHolds.toString("utf8")):[];
  if(!Array.isArray(stored)||stored.length>legacyCatalogueRecipeIds().length||
    !stored.every(x=>typeof x==="string"&&legacyCatalogueRecipeIds().includes(x))||new Set(stored).size!==stored.length)
    throw new Error("invalid catalogue hold list");
  const holds=new Set<string>(stored);
  const rows:{role:string;status:"built"|"verified"|"held"|"queued";reason?:string}[]=[];
  let newBuilds=0;
  const queued:string[]=[];
  await mkdir(target,{mode:0o700});
  for(const role of legacyCatalogueRecipeIds()){
    if(holds.has(role)){rows.push({role,status:"held",reason:"previous-hold"});continue}
    const from=join(source,role), to=join(target,role);
    const present=await lstat(from).catch(e=>{if(isMissing(e))return null;throw e;});
    if(!present){
      if(expandable(role)&&newBuilds>=1){
        rows.push({role,status:"queued",reason:"next-build-round"});
        queued.push(role);continue;
      }
      await buildCatalogueWorker(role,to,issuer);
      if(expandable(role))newBuilds++;
      rows.push({role,status:"built"});
      continue;
    }
    const candidate=await mkdtemp(join(target,".verify-"));
    try{
      const expected=join(candidate,"expected");
      await buildCatalogueWorker(role,expected,issuer);
      try{
        if(!present.isDirectory()||JSON.stringify((await readdir(from)).sort())!==JSON.stringify([...packageNames].sort()))
          throw new Error("unexpected package files");
        for(const name of packageNames.filter(n=>!previousKey||n!=="certificate.json")){
          const bytes=await regularRead(join(from,name),65536);
          if(!bytes.equals(await regularRead(join(expected,name),65536)))throw new Error("candidate differs from tested recipe");
        }
        await verifyWorkerBundle(from,issuer.id,previousKey??issuer.publicKey);
      }catch{
        rows.push({role,status:"held",reason:"package-drift"});
        holds.add(role);
        continue;
      }
      await mkdir(to,{mode:0o700});
      for(const name of packageNames)await copyFile(join(expected,name),join(to,name),constants.COPYFILE_EXCL);
      rows.push({role,status:"verified"});
    }finally{await rm(candidate,{recursive:true,force:true});}
  }
  await writeFile(join(target,"holds.json"),JSON.stringify([...holds].sort())+"\n",{flag:"wx",mode:0o600});
  await writeFile(join(target,"queue.json"),JSON.stringify(queued)+"\n",{flag:"wx",mode:0o600});
  return {rows,scope:"reviewed-candidates-only",activations:0};
}
