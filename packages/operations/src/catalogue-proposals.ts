/** Turn a missing catalogue role into a bounded, inert build assignment. */
import {workerCatalog} from "./catalog.ts";
import {hasCatalogueRecipe} from "./catalogue-builder.ts";
import {catalogLink} from "./catalog-links.ts";
import {ollamaChat} from "../../gateway/src/ollama-chat.ts";

export function nextCatalogueAssignment(round:number){
  if(!Number.isSafeInteger(round)||round<1)throw new Error("invalid build round");
  const pending=workerCatalog().filter(x=>!hasCatalogueRecipe(x.id)&&catalogLink(x.id)?.mode!=="registry-adapter");
  const role=pending[(round-1)%pending.length];
  if(!role)throw new Error("no unresolved catalogue role");
  return {
    round,role:role.id,task:role.taskKinds[0],group:role.group,specialization:role.specialization,
    capabilityGaps:[...role.requiredCapabilities],outstanding:pending.length,
    authorization:"proposal-only",
  } as const;
}

const fields=["operation","inputShape","outputShape","example","counterexample"] as const;
export type Specification=Record<typeof fields[number],string>;
export function parseCatalogueSpecification(content:string):Specification{
  if(content.length>2500)throw new Error("invalid catalogue specification length");
  const x:unknown=JSON.parse(content);
  if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).length!==fields.length||
    !fields.every(k=>Object.hasOwn(x,k)&&typeof (x as Record<string,unknown>)[k]==="string"&&
      /^[\p{L}\p{N} .,;:?!()[\]_=+/%'"-]{3,260}$/u.test((x as Specification)[k])))
    throw new Error("invalid catalogue specification shape");
  return x as Specification;
}

/** Fixed local endpoint/model. Public catalogue fields only, no repo data or arbitrary URL. */
export async function proposeCatalogueSpecification(round:number){
  const assignment=nextCatalogueAssignment(round);
  const model="qwen2.5-coder:3b";
  const tagResponse=await fetch("http://127.0.0.1:11434/api/tags",{redirect:"error",signal:AbortSignal.timeout(5000)});
  if(!tagResponse.ok)throw new Error("local model inventory unavailable");
  const {models}=await tagResponse.json();
  if(!Array.isArray(models)||!models.some(x=>x.name===model&&String(x.digest).replace(/^sha256:/,"")==="f72c60cabf6237b07f6e632b2c48d533cef25eda2efbd34bed21c5e9c01e6225"))
    throw new Error("local model digest does not match approved model");
  const request=(operation:"plan"|"revision",description:string)=>ollamaChat({
    host:"http://127.0.0.1:11434",model,signal:AbortSignal.timeout(120_000),
    maxResponseBytes:16384,operation,
  },{
    model,stream:false,format:{type:"object",properties:Object.fromEntries(fields.map(k=>[k,{type:"string",maxLength:180}])),
      required:[...fields],additionalProperties:false},options:{temperature:0,num_predict:350,num_ctx:2048},
    messages:[{role:"system",content:
      "Return one JSON object. Exactly five string fields: operation,inputShape,outputShape,example,counterexample. "+
      "Use short plain text, no code, no commands and no URLs. Give one realistic, checkable operation. Each field 3 to 180 characters."},
      {role:"user",content:description}],
  },parseCatalogueSpecification);
  const task=JSON.stringify(assignment);
  const builder=await request("plan","Design a candidate for this catalogue assignment. Do not invent access. "+task);
  // Fresh request: deliberately does not receive the Builder's proposal or output.
  const reviewer=await request("revision","Independently specify acceptance checks for this catalogue assignment. "+
    "Describe a passing and a failing example, without assuming the implementation. "+task);
  return {assignment,model,builder,reviewer,status:"inert-proposal-pair",executed:false,admitted:false};
}
