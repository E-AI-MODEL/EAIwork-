/**
 * Build one new worker from a contract, with two models that never see each other's work.
 *
 * Both write their own version from the same contract. A fixed generator, not a model, chooses new
 * inputs; the tester's version answers them, and the writer's version must give the same answers.
 * Small models calculate badly by hand, so neither is asked to. The writer hears which contract
 * example failed, but only how many hidden cases failed: otherwise it could copy the answers.
 * A finished build is a tested candidate. It is not admitted, merged or run.
 */
import {canonical,contractSha256,sha256,shapeProblem,type Assignment,type Ask,type BuildContract,type Shape} from "./build-contract.ts";
import {checkCandidate,containerRunner,runInContainer,sourceProblem,type Case,type RunCandidate,type Verdict} from "./isolated-candidate.ts";
import {checkFaults,enoughFaults,pickInputs} from "./fault-check.ts";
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
/** Hidden cases are stored as data, never as test code, so there is no test program to trust. */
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
const WRITER=[
  'Return one JSON object {"code":"..."} holding one plain JavaScript module.',
  "It has exactly one export: export function run(input) { ... } at the start of a line. Helper functions and constants are allowed.",
  "run returns a value that fits the output shape exactly. Input already fits the input shape. Do not change the input.",
  'For an input that breaks a rule shown under refusals: throw new Error("invalid input").',
  'The form, for another task: {"code":"export function run(input) {\\n  const longest = input.words.reduce((a, w) => Math.max(a, w.length), 0);\\n  return { longest };\\n}"}',
  "Write the shortest clear code. Input was already checked, so do not test types, lengths, empty lists or missing fields.",
  "Solve the general rule; do not list the examples. No imports, dates, randomness, promises, classes, console or global objects.",
].join("\n");

/**
 * Bring the module wrapper into the one accepted form. Small models often know the calculation but
 * vary the export line. Only the wrapper changes, and every check still runs on the result.
 */
export function normalizeModule(code:string):string{
  let s=code.replace(/\r\n?/g,"\n").trim().replace(/^```[a-z]*\n/,"").replace(/\n```$/,"");
  s=s.replace(/^[ \t]*(?:module\.exports\s*=\s*(?:run|\{\s*run\s*\})|exports\.run\s*=\s*run|export\s+default\s+run|export\s*\{\s*run(?:\s+as\s+default)?\s*\})\s*;?[ \t]*$/gm,"");
  const head=/^[ \t]*(?:export\s+)?(?:default\s+)?(?:function\s+run\s*\(\s*(input|\{[\w\s,]*\})\s*\)|(?:const|let|var)\s+run\s*=\s*\(?\s*(input|\{[\w\s,]*\})\s*\)?\s*=>)\s*\{/m;
  s=s.replace(head,(_m,a,b)=>{const given=a??b;return "export function run(input) {"+(given==="input"?"":"\n  const "+given+" = input;");});
  return s.trim()+"\n";
}

export const STYLE=process.env.TRIAL_STYLE??"L";export const trace:string[]=[];
const HINTS:Record<string,string>={
  "source:one-export-run-input":"the module must contain exactly one export, written as: export function run(input) {",
  "source:unstable-result":"dates, randomness and locale functions are not allowed",
  "run:load":"the code does not parse as plain JavaScript; do not use type annotations",
  "source:module-state":"do not use let or var outside a function",
};

/** New inputs that fit the shape. The contract hash is the seed, so the same contract gives the same inputs. */
export function generateInputs(contract:BuildContract,count=12):unknown[]{
  let state=parseInt(contractSha256(contract).slice(0,8),16)||1;
  const next=(n:number)=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)%n;};
  const words=new Set<string>(["a","b","c","ab"]),numbers=new Set<number>();
  // A rule usually turns at the numbers its examples use, so try those and their neighbours.
  const collect=(v:unknown)=>{if(typeof v==="string")words.add(v);else if(typeof v==="number")[v-1,v,v+1].forEach(n=>numbers.add(n));else if(v&&typeof v==="object")Object.values(v).forEach(collect);};
  contractCases(contract).forEach(c=>collect(c.input));
  const pool=[...words].sort(),turns=[...numbers].sort((a,b)=>a-b);
  const make=(s:Shape,size:number):unknown=>{switch(s.type){
    case "object":return Object.fromEntries(Object.entries(s.properties).map(([k,v])=>[k,make(v,size)]));
    // Repeated words are likely on purpose: many rules concern duplicates.
    case "array":return Array.from({length:Math.min(s.maxItems,size)},()=>make(s.items,size));
    case "string":return pool[next(pool.length)].slice(0,s.maxLength);
    case "enum":return s.values[next(s.values.length)];
    case "integer":{const fit=turns.filter(n=>n>=s.min&&n<=s.max);if(size>0&&fit.length&&next(2))return fit[next(fit.length)];
      const span=s.max-s.min,near=Math.min(span,[1,10,100,span][next(4)]);return size===0?s.min:s.min+next(near+1);}
    case "boolean":return next(2)===1;
  }};
  const seen=new Set(contractCases(contract).map(c=>canonical(c.input))),inputs:unknown[]=[];
  for(let i=0;i<count*40&&inputs.length<count;i++){
    const input=make(contract.input,i%7),id=canonical(input);
    if(!seen.has(id)){seen.add(id);inputs.push(input);}
  }
  return inputs;
}
/** What kind of wrong, in fixed words, so a run can be diagnosed without publishing generated text. */
export function faultKinds(contract:BuildContract,verdict:Verdict):string{
  const count:Record<string,number>={};
  for(const i of verdict.wrong){
    const o=verdict.observations[i];
    const kind=o.kind==="crashed"?"crash":o.kind==="refused"?"needless-refusal":shapeProblem(contract.output,o.value)?"wrong-shape":"wrong-value";
    count[kind]=(count[kind]??0)+1;
  }
  return Object.entries(count).sort().map(([k,n])=>k+"-"+n).join(",");
}
const brief=(v:unknown)=>JSON.stringify(v).slice(0,400);
/** Exact feedback for the contract's own examples; only a count for the tester's cases. */
export function feedback(verdict:Verdict,cases:readonly Case[],open:number):string{
  if(verdict.reason!=="wrong-answer")return verdict.reason??"unknown";
  const i=verdict.wrong.find(x=>x<open);
  if(i===undefined)return "all examples pass, but "+verdict.wrong.length+" other cases do not; the general rule is wrong";
  const c=cases[i],seen=verdict.observations[i];
  // Naming the wrong field points a small model at one line instead of the whole answer.
  const fields=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
  if("output" in c&&seen.kind==="value"&&fields(c.output)&&fields(seen.value)){
    const want=c.output,got=seen.value,off=Object.keys(want).filter(k=>canonical(want[k])!==canonical(got[k]??null)),right=Object.keys(want).filter(k=>!off.includes(k));
    if(off.length)return "for input "+brief(c.input)+" "+off.map(k=>k+" must be "+brief(want[k])+" but was "+(k in got?brief(got[k]):"missing")).join(" and ")+(right.length?"; "+right.join(" and ")+" was right":"");
  }
  return "for input "+brief(c.input)+" expected "+("refused" in c?"a thrown invalid input error":brief(c.output))+
    " but got "+(seen.kind==="value"?brief(seen.value):seen.kind==="refused"?"a thrown invalid input error":"a crash");
}

/** Ask one author for a version that passes the given cases. `then` may still refuse a passing version. */
async function write(author:Author,contract:BuildContract,cases:Case[],open:number,run:RunCandidate,max:number,log:string[],
  then:(source:string)=>Promise<string|null>=async()=>null):Promise<string|null>{
  const text="Contract: "+visible(contract);let hint="",last="",again=false;
  for(let attempt=1;attempt<=max;attempt++){
    const answer=await author.ask({system:WRITER,attempt,user:text+(hint?(last?"\nYour previous code:\n"+last:"")+(again?"\nYou returned the same wrong code twice. Change it this time.":"")+"\nYour previous code failed: "+hint+". Keep what is right, change what causes this, and return the corrected complete code.":"")});
    let source:string;
    try{
      trace.push(author.name+" "+contract.role+" #"+attempt+" "+answer);const {code}=jsonObject(answer,["code"]);
      if(typeof code!=="string")throw new Refused("code:string-required");
      source=normalizeModule(code);again=(STYLE==="P"||STYLE==="Q")&&source.slice(0,3000)===last;last=source.slice(0,3000);
      const problem=sourceProblem(source);if(problem)throw new Refused("source:"+problem);
    }catch(e){if(!(e instanceof Refused))throw e;log.push(e.issue);hint=HINTS[e.issue]??e.issue;continue;}
    const verdict=await checkCandidate(contract,source,cases,run);
    // A broken sandbox is not a broken worker, so it never counts as an attempt.
    if(verdict.status==="unavailable")throw new Error("sandbox unavailable: "+verdict.reason);
    if(verdict.status==="passed"){
      const issue=await then(source);
      // Only the first line is a fixed code; the rest quotes the author's own code back to it.
      log.push(issue?.split("\n")[0]??"passed");if(!issue)return source;
      hint=issue.startsWith("unnoticed-faults:")?"the answers are right, but parts of the code make no difference for valid input. Remove needless checks and simplify these lines:\n"+issue.split("\n").slice(1).join("\n"):issue;continue;
    }
    hint=HINTS[verdict.reason??""]??feedback(verdict,cases,open);
    // Log the fixed reason, not generated values.
    log.push(verdict.reason==="wrong-answer"?"wrong-answer:"+verdict.wrong.length+"-of-"+cases.length+":"+faultKinds(contract,verdict):verdict.reason!);
  }
  return null;
}

export async function buildCandidate(options:{contract:BuildContract;writer:Author;tester:Author;run?:RunCandidate;runFault?:RunCandidate;maxAttempts?:number}):Promise<Build>{
  const {contract,writer,tester,run=runInContainer,runFault=options.run??containerRunner(5000),maxAttempts=3}=options;
  if(writer.digest===tester.digest)throw new Error("writer and tester must be different models");
  const id=({name,digest}:Author):ModelIdentity=>({name,digest});
  const record:BuildRecord={format:"eaiwork-autonomous-build-v1",role:contract.role,contractSha256:contractSha256(contract),
    casesSha256:null,sourceSha256:null,writer:id(writer),tester:id(tester),caseAttempts:[],codeAttempts:[],
    outcome:"refused",reason:null,admitted:false,requestedPermissions:[]};
  const open=contractCases(contract),inputs=generateInputs(contract,48);
  let cases:Case[]|null=null;
  // The tester's version must first satisfy the contract itself; only then do its answers count.
  await write(tester,contract,open,open.length,run,maxAttempts,record.caseAttempts,async source=>{
    const result=await run(source,inputs);
    if(result.status==="unavailable")throw new Error("sandbox unavailable: "+result.reason);
    if(result.status==="failed")return "run:"+result.reason;
    if(result.observations.some(o=>o.kind==="crashed"))return "crashes on a new input that fits the input shape";
    // Keep the twelve inputs that best notice faults in the tester's own version. The writer's code plays no part.
    const faults=await checkFaults(source,inputs,result.observations,runFault);
    if(faults.status==="unavailable")throw new Error("sandbox unavailable: "+faults.reason);
    const chosen=pickInputs(12,inputs.length,faults.detectedBy);
    try{
      cases=parseCases(JSON.stringify({cases:chosen.map(i=>{const input=inputs[i];
        const o=result.observations[i];return o.kind==="value"?{input,output:o.value}:{input,refused:true};})}),contract);
      return null;
    }catch(e){if(!(e instanceof Refused))throw e;return e.issue;}
  });
  const hidden=cases as Case[]|null;
  if(!hidden)return {record:{...record,reason:"no-valid-cases"},source:null,cases:null};
  record.casesSha256=sha256(canonical(hidden));
  const all=[...open,...hidden];
  const source=await write(writer,contract,all,open.length,run,maxAttempts,record.codeAttempts,async code=>{
    const inputs=all.map(c=>c.input),normal=await run(code,inputs);
    if(normal.status!=="ran")return "run:"+normal.reason;
    const faults=await checkFaults(code,inputs,normal.observations,runFault);
    if(faults.status==="unavailable")throw new Error("sandbox unavailable: "+faults.reason);
    // The gate would refuse this. Say so now, about the writer's own lines and without any test case.
    return enoughFaults(faults)?null:"unnoticed-faults:"+(faults.tried-faults.noticed)+"-of-"+faults.tried+"\n"+faults.quiet.slice(0,6).join("\n");
  });
  if(!source)return {record:{...record,reason:"attempts-exhausted"},source:null,cases:hidden};
  return {record:{...record,sourceSha256:sha256(source),outcome:"candidate-tested"},source,cases:hidden};
}
