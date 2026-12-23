/**
 * Which workers may the factory itself use, and exactly which bytes are they?
 * Everything is read from the repository: the autonomy ledger for generated workers, the reviewed
 * recipe plus certificate for signed packages. A worker that does not match is left out with a reason.
 * Internal use is sandboxed calculation on factory data. It is not a release in the worker registry.
 */
import {createPublicKey} from "node:crypto";
import {lstat,readFile,readdir} from "node:fs/promises";
import {stripTypeScriptTypes} from "node:module";
import {join} from "node:path";
import {emptyOps,type OpsState,type WorkerContract} from "./registry.ts";
import type {RuntimeInventory} from "./selector.ts";
import {readLedger} from "./autonomy-ledger.ts";
import {GATE_ROOT} from "./autonomy-gate.ts";
import {canonical,contractSha256,readBuildContract,sha256,shapeProblem} from "./build-contract.ts";
import {legacyCatalogueRecipeIds,reviewedCatalogueMaterial} from "./catalogue-builder.ts";
import {verifyWorkerBundle} from "./worker-certificate.ts";

export type FactoryWorker={
  id:string;version:string;taskKinds:string[];origin:"generated"|"signed-package";
  sourceSha256:string;contractSha256:string;
  /** The durable record that vouches for these bytes. */
  attestation:string;
  /** Plain JavaScript for the isolated runner. Never imported by this process. */
  code:string;contract:WorkerContract;
  inputProblem(value:unknown):string|null;outputProblem(value:unknown):string|null;
};
export type FactoryWorkers={ready:FactoryWorker[];rejected:{id:string;reason:string}[]};

/** The part of JSON Schema that reviewed recipes use. Unknown keywords are refused, not ignored. */
export function schemaProblem(schema:any,value:any,at="value"):string|null{
  const known=["type","properties","required","additionalProperties","items","maxItems","maxLength","pattern","minimum","maximum","enum"];
  if(!schema||typeof schema!=="object"||Object.keys(schema).some(k=>!known.includes(k)))return at+":unsupported-schema";
  if(schema.enum)return schema.enum.includes(value)?null:at+":not-an-option";
  const types:string[]=[schema.type].flat(),is:Record<string,boolean>={object:!!value&&typeof value==="object"&&!Array.isArray(value),array:Array.isArray(value),
    string:typeof value==="string",integer:Number.isSafeInteger(value),number:Number.isFinite(value),boolean:typeof value==="boolean",null:value===null};
  if(!types.some(t=>is[t]))return at+":type";
  if(is.object){
    const p=schema.properties??{};
    for(const k of schema.required??[])if(!Object.hasOwn(value,k))return at+"."+k+":missing";
    for(const k of Object.keys(value)){
      if(!Object.hasOwn(p,k)){if(schema.additionalProperties===false)return at+":unexpected-field";continue;}
      const e=schemaProblem(p[k],value[k],at+"."+k);if(e)return e;
    }
  }else if(is.array){
    if(value.length>(schema.maxItems??Infinity))return at+":too-many-items";
    for(let i=0;i<value.length;i++){const e=schemaProblem(schema.items,value[i],at+"["+i+"]");if(e)return e;}
  }else if(is.string){
    if(value.length>(schema.maxLength??Infinity)||schema.pattern&&!new RegExp(schema.pattern).test(value))return at+":text";
  }else if(typeof value==="number"&&(value<(schema.minimum??-Infinity)||value>(schema.maximum??Infinity)))return at+":out-of-range";
  return null;
}
async function read(dir:string,name:string):Promise<string>{
  const path=join(dir,name),info=await lstat(path);
  if(!info.isFile()||info.size>65536)throw new Error("unexpected file");
  return readFile(path,"utf8");
}
const folders=async(dir:string)=>{try{return (await readdir(dir,{withFileTypes:true})).filter(d=>d.isDirectory()).map(d=>d.name).sort();}catch(e){if((e as any).code==="ENOENT")return [];throw e;}};
const SIGNED=[
  {dir:"evidence/catalogue-role-factory",issuer:"catalogue-role-fixtures",key:(role:string)=>role+"/public.pem",legacy:false},
  {dir:"evidence/legacy-catalogue-shelf/catalogue",issuer:"github-candidate-fixtures",key:()=>"../public.pem",legacy:true},
];

/** `root` is the reviewed checkout. `data` holds the worker branch; a broken ledger there stops everything. */
export async function loadFactoryWorkers(root:string,data=root):Promise<FactoryWorkers>{
  const out:FactoryWorkers={ready:[],rejected:[]};
  for(const shelf of SIGNED)for(const id of await folders(join(root,shelf.dir))){
    try{
      if(legacyCatalogueRecipeIds().includes(id)!==shelf.legacy)throw new Error("wrong shelf");
      const dir=join(root,shelf.dir,id),reviewed=reviewedCatalogueMaterial(id),source=await read(dir,"worker.ts");
      // The key lies beside the package, so the signature alone proves little. Equality with the reviewed recipe decides.
      if(source!==reviewed.source||canonical(JSON.parse(await read(dir,"contract.json")))!==canonical(reviewed.contract))throw new Error("differs from reviewed recipe");
      const subject=await verifyWorkerBundle(dir,shelf.issuer,createPublicKey(await read(join(root,shelf.dir),shelf.key(id))));
      const contract=reviewed.contract as WorkerContract;
      out.ready.push({id,version:contract.version,taskKinds:[...contract.taskKinds],origin:"signed-package",sourceSha256:subject.sourceSha256,contractSha256:subject.contractSha256,
        attestation:"certificate:"+sha256(await read(dir,"certificate.json")),code:stripTypeScriptTypes(source),contract,
        inputProblem:v=>schemaProblem(contract.inputSchema,v),outputProblem:v=>schemaProblem(contract.outputSchema,v)});
    }catch(e){out.rejected.push({id,reason:(e as Error).message.slice(0,120)});}
  }
  let text="";try{text=await readFile(join(data,"generated/ledger.jsonl"),"utf8");}catch(e){if((e as any).code!=="ENOENT")throw e;}
  const ledger=readLedger(text),entries=text.split("\n").filter(Boolean).map(l=>JSON.parse(l));
  for(const [id,w] of Object.entries(ledger.workers)){
    if(w.status!=="active"){out.rejected.push({id,reason:w.status});continue;}
    try{
      const dir=join(data,GATE_ROOT,id),source=await read(dir,"worker.js"),c=readBuildContract(await read(dir,"contract.json"));
      if(sha256(source)!==w.subject.sourceSha256)throw new Error("source-hash");
      if(c.role!==id||contractSha256(c)!==w.subject.contractSha256)throw new Error("contract-hash");
      if(sha256(canonical(JSON.parse(await read(dir,"cases.json"))))!==w.subject.casesSha256)throw new Error("cases-hash");
      const line=entries.findLast(l=>["worker.admitted","worker.repaired"].includes(l.event.type)&&l.event.role===id);
      const version="0."+entries.filter(l=>["worker.admitted","worker.repaired"].includes(l.event.type)&&l.event.role===id).length+".0";
      out.ready.push({id,version,taskKinds:[c.taskKind],origin:"generated",sourceSha256:w.subject.sourceSha256,contractSha256:w.subject.contractSha256,attestation:"ledger:"+line.hash,code:source,
        contract:{id,version,name:id,specialization:c.purpose,taskKinds:[c.taskKind],inputSchema:c.input,outputSchema:c.output,tools:[],requestedPermissions:[],
          modelPolicy:{preferred:"deterministic"},testSuite:"autonomy-gate-v1",stopConditions:["invalid-input","output-refused","source-drift"]},
        inputProblem:v=>shapeProblem(c.input,v),outputProblem:v=>shapeProblem(c.output,v)});
    }catch(e){out.rejected.push({id,reason:(e as Error).message.slice(0,120)});}
  }
  return out;
}
/** A view for the existing selector. It is rebuilt every time and never written to the operations registry. */
export function factoryRegistryView(workers:FactoryWorkers):{state:OpsState;runtime:RuntimeInventory}{
  const state=emptyOps();
  for(const w of workers.ready){const record={contract:w.contract,stage:"ready" as const,registeredAt:w.attestation,releaseEvidence:w.attestation};state.workers[w.id]=record;state.workerVersions[w.id]={[w.version]:record};}
  return {state,runtime:{adapterIds:workers.ready.map(w=>w.id),capabilities:[],grantedPermissions:[],supportedModelSizes:["deterministic"]}};
}
