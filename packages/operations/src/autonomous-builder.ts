/**
 * Build one new worker from a contract, with two models that never see each other's work.
 *
 * The writer sees the contract. The tester sees the same contract, not the code. The writer hears
 * which contract example failed, but only how many of the tester's cases failed: otherwise it could
 * copy the answers. A finished build is a tested candidate. It is not admitted, merged or run.
 */
import {canonical,contractSha256,sha256,shapeProblem,type Ask,type Assignment,type BuildContract} from "./build-contract.ts";
import {checkCandidate,runInContainer,sourceProblem,type Case,type RunCandidate,type Verdict} from "./isolated-candidate.ts";
import {workerCatalog} from "./catalog.ts";
import {catalogLink} from "./catalog-links.ts";
import {catalogueRecipeIds} from "./catalogue-builder.ts";

export type ModelIdentity={name:string;digest:string};
export type Author=ModelIdentity&{ask:Ask};
export type BuildRecord={
  format:"eaiwork-autonomous-build-v1";role:string;
  contractSha256:string;casesSha256:string|null;sourceSha256:string|null;
  writer:ModelIdentity;tester:ModelIdentity;
  caseAttempts:string[];codeAttempts:string[];
  outcome:"candidate-tested"|"refused";reason:string|null;
  admitted:false;requestedPermissions:[];
};
export type Build={record:BuildRecord;source:string|null;cases:Case[]|null};

export const contractCases=(c:BuildContract):Case[]=>[
  ...c.examples.map(e=>({input:e.input,output:e.output})),...c.refusals.map(r=>({input:r.input,refused:true as const}))];

/** Missing pure roles only: no recipe, no linked component, no capability that a pure worker lacks. */
export function autonomousAssignments():Assignment[]{
  const recipes=new Set(catalogueRecipeIds());
  return workerCatalog().filter(w=>!w.requiredCapabilities.length&&!recipes.has(w.id)&&!catalogLink(w.id))
    .sort((a,b)=>Number(b.suggestedModel==="deterministic")-Number(a.suggestedModel==="deterministic")||(a.id<b.id?-1:1))
    .map(w=>({role:w.id,taskKind:w.taskKinds[0],purpose:w.specialization}));
}

class Refused extends Error{readonly issue:string;constructor(issue:string){super(issue);this.issue=issue;}}
function jsonObject(content:string,keys:string[]):Record<string,unknown>{
  let v:any;try{v=JSON.parse(content);}catch{throw new Refused("non-json");}
  if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))throw new Refused("fields");
  return v;
}
/** The tester returns data, never test code, so there is no test program to trust. */
export function parseCases(content:string,contract:BuildContract):Case[]{
  const {cases}=jsonObject(content,["cases"]);
  if(!Array.isArray(cases)||cases.length<4||cases.length>12)throw new Refused("cases:4-to-12");
  const seen=new Set(contractCases(contract).map(c=>canonical(c.input))),outputs=new Set<string>();
  const parsed=cases.map((raw:any,i):Case=>{
    const at="cases["+i+"]",keys=raw&&typeof raw==="object"&&!Array.isArray(raw)?Object.keys(raw).sort().join():"";
    if(keys!=="input,output"&&keys!=="input,refused")throw new Refused(at+":fields");
    const problem=shapeProblem(contract.input,raw.input,at+".input");if(problem)throw new Refused(problem);
    const c=canonical(raw.input);if(seen.has(c))throw new Refused(at+":duplicate-input");seen.add(c);
    if(keys==="input,refused"){
      if(raw.refused!==true)throw new Refused(at+":fields");
      // The contract decides which rules exist. A tester cannot add one.
      if(!contract.refusals.length)throw new Refused(at+":contract-has-no-refusals");
      return {input:raw.input,refused:true};
    }
    const wrong=shapeProblem(contract.output,raw.output,at+".output");if(wrong)throw new Refused(wrong);
    outputs.add(canonical(raw.output));return {input:raw.input,output:raw.output};
  });
  if(outputs.size<2)throw new Refused("cases:one-answer-fits-all");
  return parsed;
}

const visible=(c:BuildContract)=>JSON.stringify({purpose:c.purpose,input:c.input,output:c.output,examples:c.examples,refusals:c.refusals});
const TESTER=[
  'Return one JSON object {"cases":[...]} with 5 to 8 cases for the contract you receive.',
  'A case is {"input":VALUE,"output":VALUE}, or {"input":VALUE,"refused":true} only when the contract lists refusals.',
  "Use new inputs that fit the input shape, not those in the examples. Include an empty or smallest input and a larger one.",
  "Work out every output exactly from the purpose and the examples. Outputs may not all be equal.",
].join("\n");
const WRITER=[
  'Return one JSON object {"code":"..."} holding one plain JavaScript module.',
  "It has exactly one export: export function run(input) { ... } at the start of a line. Helper functions and constants are allowed.",
  "run returns a value that fits the output shape exactly. Input already fits the input shape. Do not change the input.",
  'For an input that breaks a rule shown under refusals: throw new Error("invalid input").',
  "Solve the general rule; do not list the examples. No imports, dates, randomness, promises, classes, console or global objects.",
].join("\n");

async function draft<T>(ask:Ask,system:string,user:string,parse:(s:string)=>T,log:string[],max:number):Promise<T|null>{
  for(let attempt=1;attempt<=max;attempt++){
    const answer=await ask({system,attempt,user:user+(log.length?"\nYour previous answer was refused: "+log.at(-1)+". Return a corrected complete object.":"")});
    try{const value=parse(answer);log.push("accepted");return value;}
    catch(e){if(!(e instanceof Refused))throw e;log.push(e.issue);}
  }
  return null;
}
const brief=(v:unknown)=>JSON.stringify(v).slice(0,400);
/** Exact feedback for the contract's own examples; only a count for the tester's cases. */
export function feedback(verdict:Verdict,cases:readonly Case[],open:number):string{
  if(verdict.reason!=="wrong-answer")return verdict.reason??"unknown";
  const i=verdict.wrong.find(x=>x<open);
  if(i===undefined)return "all examples pass, but "+verdict.wrong.length+" other cases do not; the general rule is wrong";
  const c=cases[i],seen=verdict.observations[i];
  return "for input "+brief(c.input)+" expected "+("refused" in c?"a thrown invalid input error":brief(c.output))+
    " but got "+(seen.kind==="value"?brief(seen.value):seen.kind==="refused"?"a thrown invalid input error":"a crash");
}

export async function buildCandidate(options:{contract:BuildContract;writer:Author;tester:Author;run?:RunCandidate;maxAttempts?:number}):Promise<Build>{
  const {contract,writer,tester,run=runInContainer,maxAttempts=3}=options;
  if(writer.digest===tester.digest)throw new Error("writer and tester must be different models");
  const id=({name,digest}:Author):ModelIdentity=>({name,digest});
  const record:BuildRecord={format:"eaiwork-autonomous-build-v1",role:contract.role,contractSha256:contractSha256(contract),
    casesSha256:null,sourceSha256:null,writer:id(writer),tester:id(tester),caseAttempts:[],codeAttempts:[],
    outcome:"refused",reason:null,admitted:false,requestedPermissions:[]};
  const contractText="Contract: "+visible(contract);
  const cases=await draft(tester.ask,TESTER,contractText,s=>parseCases(s,contract),record.caseAttempts,maxAttempts);
  if(!cases)return {record:{...record,reason:"no-valid-cases"},source:null,cases:null};
  record.casesSha256=sha256(canonical(cases));
  const open=contractCases(contract),all=[...open,...cases];
  let hint="";
  for(let attempt=1;attempt<=maxAttempts;attempt++){
    const answer=await writer.ask({system:WRITER,attempt,user:contractText+(hint?"\nYour previous code failed: "+hint+". Return corrected complete code.":"")});
    let source:string;
    try{
      const {code}=jsonObject(answer,["code"]);
      const problem=sourceProblem(code);if(problem)throw new Refused("source:"+problem);
      source=(code as string).trim()+"\n";
    }catch(e){if(!(e instanceof Refused))throw e;hint=e.issue;record.codeAttempts.push(hint);continue;}
    const verdict=await checkCandidate(contract,source,all,run);
    // A broken sandbox is not a broken worker, so it never counts as an attempt.
    if(verdict.status==="unavailable")throw new Error("sandbox unavailable: "+verdict.reason);
    if(verdict.status==="passed"){
      record.codeAttempts.push("passed");
      return {record:{...record,sourceSha256:sha256(source),outcome:"candidate-tested"},source,cases};
    }
    hint=feedback(verdict,all,open.length);
    // Log the fixed reason, not generated values.
    record.codeAttempts.push(verdict.reason==="wrong-answer"?"wrong-answer:"+verdict.wrong.length+"-of-"+all.length:verdict.reason!);
  }
  return {record:{...record,reason:"attempts-exhausted"},source:null,cases};
}
