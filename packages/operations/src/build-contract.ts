/**
 * Turn a role proposal into a strict, closed build contract.
 *
 * A contract is data: two value shapes, worked examples and inputs that must be refused. It holds
 * no code, no permissions and no status. A model may draft one; only this parser decides whether it
 * is complete enough to build against. A valid contract says nothing about whether the role is useful.
 */
import {createHash} from "node:crypto";
import {workerBlueprint} from "./catalog.ts";
import {catalogueRecipeIds} from "./catalogue-builder.ts";

export type Shape =
  | {type:"object";properties:Record<string,Shape>}
  | {type:"array";items:Shape;maxItems:number}
  | {type:"string";maxLength:number}
  | {type:"enum";values:string[]}
  | {type:"integer";min:number;max:number}
  | {type:"boolean"};
export type Example={name:string;input:unknown;output:unknown};
export type Refusal={name:string;input:unknown};
export type BuildContract={
  format:"eaiwork-build-contract-v1";
  role:string;taskKind:string;purpose:string;
  input:Shape;output:Shape;
  examples:Example[];
  /** Inputs with the right shape that are still wrong. Shape errors are refused before a worker runs. */
  refusals:Refusal[];
  requestedPermissions:[];
};

export const LIMITS=Object.freeze({
  text:32768,depth:5,nodes:40,properties:10,arrayItems:200,stringLength:2000,
  enumValues:20,integer:1_000_000_000,examplesMin:3,examplesMax:8,refusalsMax:6,
});

/** Fixed diagnostics only. Generated text never appears in an error, because errors go back to a model. */
export class BuildContractError extends Error{
  readonly issue:string;
  constructor(issue:string){super("invalid build contract: "+issue);this.name="BuildContractError";this.issue=issue;}
}
const reject=(issue:string):never=>{throw new BuildContractError(issue)};
const slug=/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const key=/^[a-z][A-Za-z0-9]{0,39}$/;
const reserved=new Set(["constructor","prototype","valueOf","toString","toJSON","hasOwnProperty","then"]);
const plain=/^[^<>{}`\\\u0000-\u001f\u007f]+$/u;

function record(value:unknown,keys:readonly string[],at:string):Record<string,unknown>{
  if(!value||typeof value!=="object"||Array.isArray(value))reject(at+":object-required");
  const row=value as Record<string,unknown>;
  if(Object.keys(row).some(k=>!keys.includes(k)))reject(at+":unexpected-field");
  for(const k of keys)if(!Object.hasOwn(row,k))reject(at+"."+k+":missing");
  return row;
}
const whole=(value:unknown,min:number,max:number,at:string)=>{
  if(!Number.isSafeInteger(value)||(value as number)<min||(value as number)>max)reject(at+":out-of-range");
  return value as number;
};
function text(value:unknown,min:number,max:number,at:string):string{
  if(typeof value!=="string")reject(at+":string-required");
  const s=value as string;
  if(s.trim().length<min||s.length>max)reject(at+":length-"+min+"-to-"+max);
  if(!plain.test(s))reject(at+":plain-text-required");
  return s;
}

export function parseShape(value:unknown,at="shape",state={nodes:0},depth=1):Shape{
  if(++state.nodes>LIMITS.nodes)reject(at+":too-many-parts");
  if(depth>LIMITS.depth)reject(at+":too-deep");
  if(!value||typeof value!=="object"||Array.isArray(value))reject(at+":object-required");
  switch((value as {type?:unknown}).type){
    case "object":{
      const row=record(value,["type","properties"],at),given=row.properties;
      if(!given||typeof given!=="object"||Array.isArray(given))reject(at+".properties:object-required");
      const names=Object.keys(given as object);
      if(!names.length||names.length>LIMITS.properties)reject(at+".properties:count");
      const properties:Record<string,Shape>={};
      for(const name of names.sort()){
        if(!key.test(name)||reserved.has(name))reject(at+".properties:name");
        properties[name]=parseShape((given as Record<string,unknown>)[name],at+"."+name,state,depth+1);
      }
      return {type:"object",properties};
    }
    case "array":{
      const row=record(value,["type","items","maxItems"],at);
      return {type:"array",items:parseShape(row.items,at+".items",state,depth+1),
        maxItems:whole(row.maxItems,1,LIMITS.arrayItems,at+".maxItems")};
    }
    case "string":{
      const row=record(value,["type","maxLength"],at);
      return {type:"string",maxLength:whole(row.maxLength,1,LIMITS.stringLength,at+".maxLength")};
    }
    case "enum":{
      const row=record(value,["type","values"],at);
      if(!Array.isArray(row.values)||row.values.length<2||row.values.length>LIMITS.enumValues)reject(at+".values:count");
      const values=(row.values as unknown[]).map(v=>text(v,1,60,at+".values"));
      if(new Set(values).size!==values.length)reject(at+".values:duplicate");
      return {type:"enum",values};
    }
    case "integer":{
      const row=record(value,["type","min","max"],at);
      const min=whole(row.min,-LIMITS.integer,LIMITS.integer,at+".min"),max=whole(row.max,-LIMITS.integer,LIMITS.integer,at+".max");
      if(min>=max)reject(at+":empty-range");
      return {type:"integer",min,max};
    }
    case "boolean":record(value,["type"],at);return {type:"boolean"};
    default:return reject(at+".type:unknown");
  }
}

/** Where a value leaves its shape, or null when it fits. Objects are closed; nothing is coerced. */
export function shapeProblem(shape:Shape,value:unknown,at="value"):string|null{
  switch(shape.type){
    case "object":{
      if(!value||typeof value!=="object"||Array.isArray(value))return at+":object-required";
      const names=Object.keys(shape.properties);
      if(Object.keys(value).some(k=>!names.includes(k)))return at+":unexpected-field";
      for(const name of names){
        if(!Object.hasOwn(value,name))return at+"."+name+":missing";
        const problem=shapeProblem(shape.properties[name],(value as Record<string,unknown>)[name],at+"."+name);
        if(problem)return problem;
      }
      return null;
    }
    case "array":
      if(!Array.isArray(value))return at+":array-required";
      if(value.length>shape.maxItems)return at+":too-many-items";
      for(let i=0;i<value.length;i++){const p=shapeProblem(shape.items,value[i],at+"["+i+"]");if(p)return p;}
      return null;
    case "string":return typeof value!=="string"?at+":string-required":value.length>shape.maxLength?at+":too-long":null;
    case "enum":return typeof value==="string"&&shape.values.includes(value)?null:at+":not-an-option";
    case "integer":return Number.isSafeInteger(value)&&!Object.is(value,-0)&&(value as number)>=shape.min&&(value as number)<=shape.max?null:at+":integer-out-of-range";
    case "boolean":return typeof value==="boolean"?null:at+":boolean-required";
  }
}

/** Key order carries no meaning, so equal data always has one spelling and one hash. */
export function canonical(value:unknown):string{
  if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
  if(value&&typeof value==="object")return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonical((value as Record<string,unknown>)[k])).join(",")+"}";
  return JSON.stringify(value);
}
export const sha256=(value:string)=>createHash("sha256").update(value,"utf8").digest("hex");
export const contractSha256=(contract:BuildContract)=>sha256(canonical(contract));
/** Same behaviour under another name is still a duplicate. */
export const behaviourKey=(c:BuildContract)=>sha256(canonical({input:c.input,output:c.output,
  examples:c.examples.map(e=>canonical({input:e.input,output:e.output})).sort(),refusals:c.refusals.map(r=>canonical(r.input)).sort()}));

export type Assignment={role:string;taskKind:string;purpose:string};
export type KnownContract={role:string;behaviour:string};

export function parseBuildContract(content:string,assignment:Assignment,known:readonly KnownContract[]=[]):BuildContract{
  if(typeof content!=="string"||content.length>LIMITS.text)reject("contract:too-long");
  let value:unknown;try{value=JSON.parse(content);}catch{reject("contract:non-json");}
  const row=record(value,["input","output","examples","refusals"],"contract");
  const {role,taskKind}=assignment;
  if(!slug.test(role)||role.length>60)reject("role:slug-required");
  if(!slug.test(taskKind)||taskKind.length>60)reject("taskKind:slug-required");
  const purpose=text(assignment.purpose,3,300,"purpose");
  if(catalogueRecipeIds().includes(role)||known.some(k=>k.role===role))reject("role:duplicate");
  const blueprint=workerBlueprint(role);
  if(blueprint&&!blueprint.taskKinds.includes(taskKind))reject("taskKind:catalogue-mismatch");
  // A pure worker cannot do this work; admitting one would overstate what was built.
  if(blueprint?.requiredCapabilities.length)reject("role:needs-capability");

  const input=parseShape(row.input,"input"),output=parseShape(row.output,"output");
  if(input.type!=="object"||output.type!=="object")reject("contract:object-shapes-required");
  if(!Array.isArray(row.examples)||row.examples.length<LIMITS.examplesMin||row.examples.length>LIMITS.examplesMax)reject("examples:count");
  if(!Array.isArray(row.refusals)||row.refusals.length>LIMITS.refusalsMax)reject("refusals:count");
  const seen=new Set<string>(),outputs=new Set<string>();
  const once=(v:unknown,at:string)=>{const c=canonical(v);if(seen.has(c))reject(at+":duplicate-input");seen.add(c);};
  const examples=(row.examples as unknown[]).map((raw,i)=>{
    const at="examples["+i+"]",e=record(raw,["name","input","output"],at),name=text(e.name,3,100,at+".name");
    const wrongIn=shapeProblem(input,e.input,at+".input");if(wrongIn)reject(wrongIn);
    const wrongOut=shapeProblem(output,e.output,at+".output");if(wrongOut)reject(wrongOut);
    once(e.input,at);outputs.add(canonical(e.output));
    return {name,input:e.input,output:e.output};
  });
  // One fixed answer would satisfy examples that all share an output.
  if(outputs.size<2)reject("examples:one-answer-fits-all");
  const refusals=(row.refusals as unknown[]).map((raw,i)=>{
    const at="refusals["+i+"]",e=record(raw,["name","input"],at),name=text(e.name,3,100,at+".name");
    if(shapeProblem(input,e.input,at+".input"))reject(at+":already-refused-by-shape");
    once(e.input,at);
    return {name,input:e.input};
  });
  const contract:BuildContract={format:"eaiwork-build-contract-v1",role,taskKind,purpose,input,output,examples,refusals,requestedPermissions:[]};
  const behaviour=behaviourKey(contract);
  if(known.some(k=>k.behaviour===behaviour))reject("contract:duplicate-behaviour");
  return contract;
}

/** Re-read a stored contract from its bytes. Nothing in the file is trusted because it was stored. */
export function readBuildContract(content:string,known:readonly KnownContract[]=[]):BuildContract{
  let v:unknown;try{v=JSON.parse(content);}catch{reject("contract:non-json");}
  const row=record(v,["format","role","taskKind","purpose","input","output","examples","refusals","requestedPermissions"],"contract");
  if(row.format!=="eaiwork-build-contract-v1")reject("format:unknown");
  if(!Array.isArray(row.requestedPermissions)||row.requestedPermissions.length)reject("requestedPermissions:not-allowed");
  const {input,output,examples,refusals}=row;
  if([row.role,row.taskKind,row.purpose].some(x=>typeof x!=="string"))reject("contract:string-required");
  return parseBuildContract(JSON.stringify({input,output,examples,refusals}),
    {role:row.role as string,taskKind:row.taskKind as string,purpose:row.purpose as string},known);
}

/** One request to one model. The caller fixes host, model and limits; this module never sees them. */
export type Ask=(request:{system:string;user:string;attempt:number})=>Promise<string>;
const SYSTEM=[
  "Return one JSON object with exactly these fields: input, output, examples, refusals.",
  "input and output are shapes. A shape is one of:",
  '{"type":"object","properties":{NAME:SHAPE}} , {"type":"array","items":SHAPE,"maxItems":N} , {"type":"string","maxLength":N} ,',
  '{"type":"enum","values":["a","b"]} , {"type":"integer","min":N,"max":N} , {"type":"boolean"}.',
  "input and output are both object shapes. All properties are required. Names are camelCase. No decimals and no null.",
  "examples has 3 to 5 items: {\"name\":TEXT,\"input\":VALUE,\"output\":VALUE}. Every value fits its shape. Inputs differ, and outputs are not all equal.",
  "refusals has 0 to 3 items: {\"name\":TEXT,\"input\":VALUE}. Such an input fits the shape but breaks a rule, for example a duplicate id.",
  "Choose one small calculation on the input alone: no files, network, dates or randomness. Work out every output exactly.",
].join("\n");

/** A refused draft returns only the fixed issue code. After the last attempt the role stays unbuilt. */
export async function draftBuildContract(assignment:Assignment,ask:Ask,known:readonly KnownContract[]=[],maxAttempts=3):Promise<{contract:BuildContract;attempts:string[]}>{
  const attempts:string[]=[];
  for(let attempt=1;attempt<=maxAttempts;attempt++){
    const last=attempts.at(-1);
    const answer=await ask({system:SYSTEM,attempt,user:"Role: "+assignment.role+". Task: "+assignment.taskKind+". Purpose: "+assignment.purpose+
      (last?"\nYour previous contract was refused: "+last+". Return a corrected complete object.":"")});
    try{return {contract:parseBuildContract(answer,assignment,known),attempts:[...attempts,"accepted"]};}
    catch(e){
      if(!(e instanceof BuildContractError))throw e;
      // A different answer cannot change who the assignment is for.
      if(/^(role|taskKind|purpose):/.test(e.issue))throw e;
      attempts.push(e.issue);
    }
  }
  throw new BuildContractError("attempts-exhausted:"+attempts.at(-1));
}
