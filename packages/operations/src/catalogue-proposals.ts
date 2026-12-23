/** Turn missing and novel catalogue roles into bounded, inert build assignments. */
import {createHash} from "node:crypto";
import {catalogueBuildQueue} from "./catalogue-build-queue.ts";
import {workerCatalog} from "./catalog.ts";
import {ollamaChat,OllamaOutputError} from "../../gateway/src/ollama-chat.ts";

export function nextCatalogueAssignment(round:number){
  if(!Number.isSafeInteger(round)||round<1)throw new Error("invalid build round");
  const pending=catalogueBuildQueue().filter(x=>x.state==="held");
  const role=pending[(round-1)%pending.length];
  if(!role)throw new Error("no unresolved catalogue role");
  return {
    round,role:role.role,task:role.task,group:role.group,specialization:role.specialization,
    capabilityGaps:[...role.capabilityGaps],outstanding:pending.length,
    authorization:"proposal-only",
  } as const;
}

const fields=["operation","inputShape","outputShape","example","counterexample"] as const;
const seedFields=["roleId","taskKind","supportsRole","reason","difference"] as const;
const detailOperationFields=["name","specialization","inputShape","outputShape","check"] as const;
const detailHierarchyFields=["group","parentRole","overlapRole"] as const;
const detailFields=["name","group","parentRole","specialization","inputShape","outputShape","check","overlapRole"] as const;
const novelFields=["roleId","taskKind","name","group","parentRole","supportsRole","specialization","reason","inputShape","outputShape","check","overlapRole","difference"] as const;
export type Specification=Record<typeof fields[number],string>;
export type NovelRoleSeed=Record<typeof seedFields[number],string>;
export type NovelRoleDetail=Record<typeof detailFields[number],string>;
export type NovelRoleSpecification=Record<typeof novelFields[number],string>;
const groups=["plannen","zoeken","analyseren","uitvoeren","controleren","samenvoegen"];
const plainPattern="^[^<>{}`\\\\\\u0000-\\u001f\\u007f]+$";
const plain=new RegExp(plainPattern,"u");
const identifierPattern="^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$";
const identifier=new RegExp(identifierPattern,"u");
const plainField={type:"string",minLength:3,maxLength:180,pattern:plainPattern};
const novelTextField={...plainField,maxLength:100};
const detailTextField={...plainField,maxLength:75};
const identifierField={type:"string",minLength:3,maxLength:60,pattern:identifierPattern};
const known=()=>workerCatalog();
const knownIds=()=>known().map(r=>r.id);
const unique=(values:string[])=>[...new Set(values)];
export const catalogueSpecificationSchema=()=>({type:"object",properties:Object.fromEntries(fields.map(k=>[k,plainField])),required:[...fields],additionalProperties:false});
export const novelRoleSchema=()=>({type:"object",properties:{roleId:identifierField,taskKind:identifierField,name:novelTextField,group:{enum:groups},parentRole:{enum:unique(["none",...knownIds()])},supportsRole:{enum:knownIds()},specialization:novelTextField,reason:novelTextField,inputShape:novelTextField,outputShape:novelTextField,check:novelTextField,overlapRole:{enum:unique(["none",...knownIds()])},difference:novelTextField},required:[...novelFields],additionalProperties:false});
export const novelSeedSchema=()=>({type:"object",properties:{roleId:identifierField,taskKind:identifierField,supportsRole:{enum:knownIds()},reason:novelTextField,difference:novelTextField},required:[...seedFields],additionalProperties:false});
export const novelDetailSchema=()=>({type:"object",properties:{name:detailTextField,group:{enum:groups},parentRole:{enum:unique(["none",...knownIds()])},specialization:detailTextField,inputShape:detailTextField,outputShape:detailTextField,check:detailTextField,overlapRole:{enum:unique(["none",...knownIds()])}},required:[...detailFields],additionalProperties:false});
const detailSubsetSchema=(fields:readonly string[])=>({type:"object",properties:Object.fromEntries(Object.entries(novelDetailSchema().properties).filter(([key])=>fields.includes(key))),required:[...fields],additionalProperties:false});

/** Fixed diagnostics only. Never include generated text or arbitrary field names in errors. */
export class CatalogueProposalError extends Error {
  readonly issue:string;
  constructor(issue:string){super("invalid catalogue specification: "+issue);this.name="CatalogueProposalError";this.issue=issue;}
}
const reject=(issue:string):never=>{throw new CatalogueProposalError(issue)};
function flatObject(content:string,expected:readonly string[],max:number){
  if(content.length>max)reject("response-too-long");
  let value:unknown;try{value=JSON.parse(content);}catch{reject("non-json");}
  if(!value||typeof value!=="object"||Array.isArray(value))reject("object-required");
  const obj=value as Record<string,unknown>;
  if(Object.keys(obj).some(k=>!expected.includes(k)))reject("unexpected-field");
  for(const k of expected){if(!Object.hasOwn(obj,k))reject(k+":missing");if(typeof obj[k]!=="string")reject(k+":string-required");}
  // JSON.parse silently accepts duplicate keys. Walk the valid, flat string-object grammar.
  const token=/\s*"(?:[^"\\\u0000-\u001f]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*"/y;
  const ws=()=>{while(/\s/u.test(content[cursor]??" ")&&cursor<content.length)cursor++;};
  let cursor=0;ws();cursor++;const seen=new Set<string>();
  const string=()=>{token.lastIndex=cursor;const match=token.exec(content);if(!match)reject("string-object-required");cursor=token.lastIndex;return JSON.parse(match![0]);};
  while(true){ws();if(content[cursor]==="}")break;const key=string();if(seen.has(key))reject("duplicate-field");seen.add(key);ws();if(content[cursor++]!==":")reject("string-object-required");string();ws();if(content[cursor]==="}")break;if(content[cursor++]!==",")reject("string-object-required");}
  return obj as Record<string,string>;
}
function validatePlain(key:string,value:string,max=180){
  const length=[...value].length;
  if(length<3||length>max||value.trim().length<3)reject(key+":length-3-to-"+max);
  if(!plain.test(value))reject(key+":plain-text-required");
  if(/(?:https?:\/\/|www\.)/iu.test(value))reject(key+":url-not-allowed");
}
export function parseCatalogueSpecification(content:string):Specification{
  const obj=flatObject(content,fields,2500);for(const k of fields)validatePlain(k,obj[k]);return obj as Specification;
}

/** First pass is independently useful discovery evidence, not a complete role contract. */
export function parseNovelSeed(content:string,reserved:readonly {roleId:string}[]=[]):NovelRoleSeed{
  const obj=flatObject(content,seedFields,2000);
  for(const k of ["roleId","taskKind"]){if(obj[k].length<3||obj[k].length>60||!identifier.test(obj[k]))reject(k+":slug-required");}
  for(const k of ["reason","difference"])validatePlain(k,obj[k],100);
  if(!knownIds().includes(obj.supportsRole))reject("supportsRole:unknown-catalogue-role");
  if([...knownIds(),...reserved.map(r=>r.roleId)].includes(obj.roleId))reject("roleId:duplicate");
  return obj as NovelRoleSeed;
}
function parseNovelDetailPart(content:string,fields:readonly string[]){
  const obj=flatObject(content,fields,2500);
  for(const k of fields){
    if(k==="group"){if(!groups.includes(obj[k]))reject("group:unknown");}
    else if(k==="parentRole"||k==="overlapRole"){if(obj[k]!=="none"&&!knownIds().includes(obj[k]))reject(k+":unknown-catalogue-role");}
    else validatePlain(k,obj[k],75);
  }
  return obj;
}
export function parseNovelDetail(content:string):NovelRoleDetail{return parseNovelDetailPart(content,detailFields) as NovelRoleDetail;}

export function novelSeedRecord(round:number,seed:NovelRoleSeed){
  if(!Number.isSafeInteger(round)||round<1)throw new Error("invalid build round");
  const role=parseNovelSeed(JSON.stringify(seed));
  return {round,kind:"novel-role-seed",role,status:"inert-seed-awaiting-detail",authorization:"proposal-only",requestedPermissions:[],executed:false,admitted:false,
    dedupeKey:createHash("sha256").update(JSON.stringify([role.roleId,role.taskKind])).digest("hex"),overlapSignals:overlapSignals(role),
    next:"complete input/output and separate test proposal; do not build from seed alone"} as const;
}
/** Distinct identity is checked, but semantic novelty remains a human review question. */
export function parseNovelRole(content:string,reserved:readonly {roleId:string;taskKind:string;name:string}[]=[]):NovelRoleSpecification{
  const obj=flatObject(content,novelFields,4500);
  for(const k of ["roleId","taskKind"]){if(obj[k].length<3||obj[k].length>60||!identifier.test(obj[k]))reject(k+":slug-required");}
  for(const k of ["name","specialization","reason","inputShape","outputShape","check","difference"])validatePlain(k,obj[k],100);
  if(!groups.includes(obj.group))reject("group:unknown");
  const ids=knownIds();for(const k of ["parentRole","overlapRole"]){if(obj[k]!=="none"&&!ids.includes(obj[k]))reject(k+":unknown-catalogue-role");}
  if(!ids.includes(obj.supportsRole))reject("supportsRole:unknown-catalogue-role");
  const comparable=[...known().map(r=>({roleId:r.id})),...reserved];
  if(comparable.some(r=>r.roleId===obj.roleId))reject("roleId:duplicate");
  return obj as NovelRoleSpecification;
}
function overlapSignals(role:NovelRoleSeed & Partial<NovelRoleDetail>){
  const normalize=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");
  return known().flatMap(r=>{
    const signals:string[]=[];
    if(r.taskKinds.some(task=>normalize(task)===normalize(role.taskKind)))signals.push("shared-task");
    if(role.name&&normalize(r.name)===normalize(role.name))signals.push("shared-name");
    if(normalize(r.id)===normalize(role.roleId))signals.push("similar-id");
    if(r.id===role.overlapRole)signals.push("proposed-overlap");
    return signals.length?[{role:r.id,signals}]:[];
  });
}
export function novelRoleProposal(round:number,spec:NovelRoleSpecification){
  if(!Number.isSafeInteger(round)||round<1)throw new Error("invalid build round");
  const role=parseNovelRole(JSON.stringify(spec));
  return {round,kind:"novel-role-proposal",role,status:"inert-proposal",authorization:"proposal-only",requestedPermissions:[],executed:false,admitted:false,
    overlapSignals:overlapSignals(role),dedupeKey:createHash("sha256").update(JSON.stringify([role.roleId,role.taskKind])).digest("hex"),
    next:"review overlap and hierarchy; approve role identity, reviewed implementation recipe and separate fixtures in a candidate PR before building"} as const;
}

/** One repair attempt for output-contract failures. No raw text is echoed, no retry of transport or HTTP failures. */
export async function requestWithRepair<T>(request:(attempt:number,issue?:string)=>Promise<T>):Promise<T>{
  try{return await request(1);}catch(e){
    const issue=e instanceof CatalogueProposalError?e.issue:e instanceof OllamaOutputError&&["empty-content","incomplete-response","non-json","invalid-object"].includes(e.code)?e.code:null;
    if(!issue)throw e;
    try{return await request(2,issue);}catch(second){
      if(second instanceof CatalogueProposalError)throw new CatalogueProposalError("repair-exhausted:"+second.issue);
      throw second;
    }
  }
}
/** Separate "the model gave no usable proposal" from "the run is broken". Only the first is an outcome. */
export async function proposalOutcome<T>(work:()=>Promise<T>):Promise<{valid:true;value:T}|{valid:false;issue:string}>{
  try{return {valid:true,value:await work()};}
  catch(e){
    if(e instanceof CatalogueProposalError)return {valid:false,issue:e.issue};
    if(e instanceof OllamaOutputError)return {valid:false,issue:e.code};
    throw e;
  }
}
const model="qwen2.5-coder:3b";
async function verifyModel(){
  const tagResponse=await fetch("http://127.0.0.1:11434/api/tags",{redirect:"error",signal:AbortSignal.timeout(5000)});
  if(!tagResponse.ok)throw new Error("local model inventory unavailable");
  const {models}=await tagResponse.json();
  if(!Array.isArray(models)||!models.some(x=>x.name===model&&String(x.digest).replace(/^sha256:/,"")==="f72c60cabf6237b07f6e632b2c48d533cef25eda2efbd34bed21c5e9c01e6225"))throw new Error("local model digest does not match approved model");
}
const textRules=(max:number)=>"Use single-line plain text, 3 to "+max+" characters per descriptive field. Prefer short phrases. No braces, angle brackets, backticks, backslashes, URLs, code or commands. Describe input and output in words, not JSON.";
function request<T>(operation:"plan"|"revision",description:string,format:object,system:string,parse:(s:string)=>T,tokens:number,ctx:number,max=180,timeout=120_000){
 // Repeating a refused answer at temperature 0 mostly repeats the mistake.
 return requestWithRepair((attempt,issue)=>ollamaChat({host:"http://127.0.0.1:11434",model,signal:AbortSignal.timeout(timeout),maxResponseBytes:16384,operation,attempt},
 {model,stream:false,format,options:{temperature:attempt===1?0:0.4,seed:attempt,num_predict:tokens,num_ctx:ctx},messages:[{role:"system",content:system+" "+textRules(max)+(issue?" Previous response rejected: "+issue+". Return one corrected complete object.":"")},{role:"user",content:description}]},parse));
}
/** Fixed local endpoint/model. Public catalogue fields only, no repo data or arbitrary URL. */
export async function proposeCatalogueSpecification(round:number){
  const assignment=nextCatalogueAssignment(round);await verifyModel();const task=JSON.stringify(assignment);
  const system="Return one JSON object. Exactly five string fields: operation,inputShape,outputShape,example,counterexample. Give one realistic, checkable operation.";
  const builder=await request("plan","Design a candidate for this catalogue assignment. Do not invent access. "+task,catalogueSpecificationSchema(),system,parseCatalogueSpecification,500,2048);
  // Fresh request: deliberately does not receive the Builder's proposal or output.
  const reviewer=await request("revision","Independently specify acceptance checks for this catalogue assignment. Describe a passing and a failing example, without assuming implementation. "+task,catalogueSpecificationSchema(),system,parseCatalogueSpecification,500,2048);
  return {assignment,model,builder,reviewer,status:"inert-proposal-pair",executed:false,admitted:false};
}
/** Separate small seed and detail calls. Seed may be archived before elaboration. */
export async function proposeNovelCatalogueSeed(round:number){
  if(!Number.isSafeInteger(round)||round<1)throw new Error("invalid build round");await verifyModel();
  const existing=known().map(r=>r.id+":"+r.taskKinds[0]+":"+r.group).join("\n");
  const system="Return exactly five required string fields. Propose a genuinely different narrow role, not a renaming. roleId must be a new lower-case hyphenated slug, taskKind a lower-case hyphenated slug. supportsRole is an existing role ID that benefits directly. reason names the missing capability, difference the distinct operation or scale. A shared task kind is permitted. No external actions or requested permissions.";
  const seed=await request("plan","Suggest one concrete new capability not covered by this public catalogue and name the existing role it helps. Existing roles: "+existing,novelSeedSchema(),system,parseNovelSeed,350,3072,100,180_000);
  return {...novelSeedRecord(round,seed),model};
}
/** Accept only a previously validated seed. It contributes no authority even if elaboration succeeds. */
export async function expandNovelCatalogueSeed(round:number,seed:NovelRoleSeed){
  const record=novelSeedRecord(round,seed);await verifyModel();
  const task="Elaborate without renaming the seed. Seed: "+JSON.stringify(record.role);
  const op=await request("revision",task,detailSubsetSchema(detailOperationFields),"Return exactly five required string fields. Name the role and describe one local operation, input, output and concrete acceptance check in words. No external actions or requested permissions.",s=>parseNovelDetailPart(s,detailOperationFields),350,2048,75,180_000);
  const hierarchy=await request("revision",task+". Existing role IDs: "+knownIds().join(", "),detailSubsetSchema(detailHierarchyFields),"Return exactly three required string fields. group is one listed group. parentRole and overlapRole are an existing role ID or none. Choose the most relevant hierarchy and overlap. No external actions or requested permissions.",s=>parseNovelDetailPart(s,detailHierarchyFields),200,2048,75,180_000);
  const detail=parseNovelDetail(JSON.stringify({...op,...hierarchy}));
  return {...novelRoleProposal(round,{...record.role,...detail}),model,seedDedupeKey:record.dedupeKey};
}
export async function proposeNewCatalogueRole(round:number){
  const seed=await proposeNovelCatalogueSeed(round);return expandNovelCatalogueSeed(round,seed.role);
}
