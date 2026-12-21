/** Compile only reviewed, deterministic catalogue recipes. No model or user code is executed. */
import {deepStrictEqual,throws} from "node:assert/strict";
import {createHash} from "node:crypto";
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
export async function reconcileCatalogueWorkers(previous:string,next:string,issuer:WorkerIssuer){
  if(!issuer)throw new Error("catalogue recovery requires a trusted issuer");
  const source=resolve(previous), target=resolve(next);
  if(source===target)throw new Error("recovery requires a new output directory");
  const old=await lstat(source).catch(e=>{if(isMissing(e))return null;throw e;});
  if(old&&!old.isDirectory())throw new Error("catalogue checkpoint is not a directory");
  const holdPath=join(source,"holds.json");
  const priorHolds=old?await regularRead(holdPath,4096).catch(e=>{if(isMissing(e))return null;throw e;}):null;
  const stored:unknown=priorHolds?JSON.parse(priorHolds.toString("utf8")):[];
  if(!Array.isArray(stored)||stored.length>catalogueRecipeIds().length||
    !stored.every(x=>typeof x==="string"&&hasCatalogueRecipe(x))||new Set(stored).size!==stored.length)
    throw new Error("invalid catalogue hold list");
  const holds=new Set<string>(stored);
  const rows:{role:string;status:"built"|"verified"|"held"|"queued";reason?:string}[]=[];
  let newBuilds=0;
  const queued:string[]=[];
  await mkdir(target,{mode:0o700});
  for(const role of catalogueRecipeIds()){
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
        for(const name of packageNames){
          const bytes=await regularRead(join(from,name),65536);
          if(!bytes.equals(await regularRead(join(expected,name),65536)))throw new Error("candidate differs from tested recipe");
        }
        await verifyWorkerBundle(from,issuer.id,issuer.publicKey);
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
