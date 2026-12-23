/**
 * Draft a contract in small steps that a local model can manage.
 *
 * 1. The model names one narrow rule and flat lists of fields. Fixed code turns those into shapes.
 * 2. The model works out examples. Its output format is generated from the shapes, so it always fits.
 * 3. It answers the same inputs again without seeing its first answers. Only equal answers remain.
 *
 * Step 3 removes slips, not a shared misunderstanding: it is the same model twice. The strict parser
 * and two independent implementations still decide later whether anything is built.
 */
import {BuildContractError,LIMITS,canonical,parseBuildContract,sha256,shapeProblem,type Ask,type Assignment,type BuildContract,type KnownContract,type Shape} from "./build-contract.ts";

const SCALAR=["integer","text","flag","choice"] as const,KINDS=[...SCALAR,"integer-list","text-list","record-list"] as const;
const name={type:"string",pattern:"^[a-z][A-Za-z0-9]{0,29}$"},choices={type:"array",items:{type:"string"},maxItems:6};
const column={type:"object",properties:{name,kind:{enum:SCALAR},choices},required:["name","kind","choices"],additionalProperties:false};
const field={type:"object",properties:{name,kind:{enum:KINDS},choices,columns:{type:"array",items:column,maxItems:4}},required:["name","kind","choices","columns"],additionalProperties:false};
export const PLAN_FORMAT={type:"object",properties:{rule:{type:"string",maxLength:200},input:{type:"array",items:field,minItems:1,maxItems:3},output:{type:"array",items:field,minItems:1,maxItems:3}},required:["rule","input","output"],additionalProperties:false};

/** The same limits as our own parser, in the notation that constrains a model's output. */
export function jsonSchema(s:Shape):Record<string,unknown>{
  switch(s.type){
    case "object":return {type:"object",properties:Object.fromEntries(Object.entries(s.properties).map(([k,v])=>[k,jsonSchema(v)])),required:Object.keys(s.properties),additionalProperties:false};
    case "array":return {type:"array",items:jsonSchema(s.items),maxItems:Math.min(s.maxItems,5)};
    case "enum":return {enum:s.values};
    default:return {type:s.type};
  }
}
const refuse=(issue:string):never=>{throw new BuildContractError(issue)};
function fieldShape(f:any,at:string):Shape{
  const options=Array.isArray(f?.choices)?[...new Set(f.choices.filter((c:unknown)=>typeof c==="string"&&c.trim()))]:[];
  switch(f?.kind){
    case "integer":return {type:"integer",min:0,max:10000};
    case "text":return {type:"string",maxLength:60};
    case "flag":return {type:"boolean"};
    case "choice":return options.length<2?refuse(at+":choices"):{type:"enum",values:options as string[]};
    case "integer-list":return {type:"array",items:{type:"integer",min:0,max:10000},maxItems:20};
    case "text-list":return {type:"array",items:{type:"string",maxLength:60},maxItems:20};
    case "record-list":return {type:"array",items:fields(f.columns,at+".columns",true),maxItems:20};
    default:return refuse(at+".kind:unknown");
  }
}
function fields(list:unknown,at:string,flat=false):Shape{
  if(!Array.isArray(list)||!list.length)return refuse(at+":count");
  const properties:Record<string,Shape>={};
  list.forEach((f:any,i)=>{
    const where=at+"["+i+"]";
    if(typeof f?.name!=="string"||Object.hasOwn(properties,f.name))refuse(where+".name:duplicate");
    if(flat&&!SCALAR.includes(f.kind))refuse(where+".kind:unknown");
    properties[f.name]=fieldShape(f,where);
  });
  return {type:"object",properties};
}
const json=(content:string,at:string):any=>{try{return JSON.parse(content);}catch{return refuse(at+":non-json");}};
/**
 * A model's narrow rule never takes the name of the whole catalogue role. "Texts differ" is not a
 * contradiction review, however well the code is tested, so the worker is registered as a part.
 */
export const partOf=(assignment:Assignment,rule:string):Assignment=>({
  role:assignment.role.slice(0,46).replace(/-+$/,"")+"-part-"+sha256(rule).slice(0,8),
  taskKind:assignment.taskKind.slice(0,54).replace(/-+$/,"")+"-part",purpose:("Part of "+assignment.role+". "+rule).slice(0,300)});
/** Fixed code owns every limit. The model only chooses names, kinds and one sentence. */
export function compilePlan(content:string):{rule:string;input:Shape;output:Shape}{
  const v=json(content,"plan");
  if(typeof v?.rule!=="string"||v.rule.trim().length<10)refuse("plan.rule:length-10-to-200");
  return {rule:v.rule.replace(/[<>{}`\\\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,200),input:fields(v.input,"plan.input"),output:fields(v.output,"plan.output")};
}
const PLAN=[
  "Design one very small worker: a pure calculation on its input. Return the rule and the fields of input and output.",
  "rule: one exact English sentence of at most 30 words that fully decides the output. Say how ties, order and duplicates are handled.",
  "Good rules count, add up, compare, filter, sort or join given values. No judgement of meaning, no files, web, dates or chance.",
  "Name outputs literally after what is calculated, such as equal, count or missing. Equal text does not show agreement, quality or truth.",
  "kind is integer, text, flag, choice, integer-list, text-list or record-list. choices only for choice, columns only for record-list; otherwise empty lists.",
  "Use 1 or 2 input fields and 1 or 2 output fields with camelCase names.",
].join("\n");
const EXAMPLES="Return 6 examples of this worker. Each has a short name, an input, your working in a few words, and the exact output by the rule. Use small values. Include an empty or smallest input. All inputs differ and the outputs vary.";
const AGAIN="Apply the rule to each input. For each, in the same order, give your working in a few words and the exact output.";

export async function draftContractInSteps(assignment:Assignment,ask:Ask,known:readonly KnownContract[]=[],maxAttempts=3):Promise<{contract:BuildContract;attempts:string[]}>{
  const attempts:string[]=[];
  for(let attempt=1;attempt<=maxAttempts;attempt++){
    const last=attempts.at(-1);
    try{
      const plan=compilePlan(await ask({system:PLAN,attempt,format:PLAN_FORMAT,user:"Role: "+assignment.role+". Task: "+assignment.taskKind+". Purpose (Dutch): "+assignment.purpose+
        (last?"\nYour previous design was refused: "+last+". Choose a simpler rule.":"")}));
      const about="Rule: "+plan.rule,note={type:"string",maxLength:160},input=jsonSchema(plan.input),output=jsonSchema(plan.output);
      const row={type:"object",properties:{name:{type:"string",maxLength:60},input,working:note,output},required:["name","input","working","output"],additionalProperties:false};
      const first=json(await ask({system:EXAMPLES,attempt,user:about,format:{type:"object",properties:{examples:{type:"array",items:row,minItems:6,maxItems:6}},required:["examples"],additionalProperties:false}}),"examples").examples;
      const seen=new Set<string>();
      const usable=(Array.isArray(first)?first:[]).filter((e:any)=>{
        const id=canonical(e?.input??null);
        if(seen.has(id)||shapeProblem(plan.input,e?.input)||shapeProblem(plan.output,e?.output))return false;
        seen.add(id);return true;
      });
      if(usable.length<LIMITS.examplesMin)refuse("examples:usable-"+usable.length);
      const answer={type:"object",properties:{working:note,output},required:["working","output"],additionalProperties:false};
      const second=json(await ask({system:AGAIN,attempt,user:about+"\nInputs: "+JSON.stringify(usable.map((e:any)=>e.input)),
        format:{type:"object",properties:{answers:{type:"array",items:answer,minItems:usable.length,maxItems:usable.length}},required:["answers"],additionalProperties:false}}),"answers").answers;
      const agreed=usable.filter((e:any,i:number)=>canonical(second?.[i]?.output??null)===canonical(e.output));
      if(agreed.length<LIMITS.examplesMin)refuse("examples:agreed-"+agreed.length+"-of-"+usable.length);
      const contract=parseBuildContract(JSON.stringify({input:plan.input,output:plan.output,refusals:[],
        examples:agreed.map((e:any,i:number)=>({name:"example "+(i+1),input:e.input,output:e.output}))}),
        partOf(assignment,plan.rule),known);
      return {contract,attempts:[...attempts,"accepted:agreed-"+agreed.length+"-of-"+usable.length]};
    }catch(e){
      if(!(e instanceof BuildContractError))throw e;
      if(/^(role|taskKind):/.test(e.issue))throw e;
      attempts.push(e.issue);
    }
  }
  throw new BuildContractError("attempts-exhausted:"+attempts.at(-1));
}
