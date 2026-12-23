import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {behaviourKey,canonical,contractSha256,parseBuildContract,sha256,type BuildContract} from "../packages/operations/src/build-contract.ts";
import {GATE_FILES,GATE_ROOT,judgeCandidate,type Candidate,type Policy} from "../packages/operations/src/autonomy-gate.ts";
import {containerRunner,type RunCandidate} from "../packages/operations/src/isolated-candidate.ts";
import {maskText,mutants} from "../packages/operations/src/mutants.ts";

const contract=parseBuildContract(JSON.stringify({
  input:{type:"object",properties:{ids:{type:"array",items:{type:"string",maxLength:20},maxItems:20}}},
  output:{type:"object",properties:{count:{type:"integer",min:0,max:20}}},
  examples:[{name:"none",input:{ids:[]},output:{count:0}},{name:"one",input:{ids:["a"]},output:{count:1}},{name:"two",input:{ids:["a","b"]},output:{count:2}}],
  refusals:[{name:"same id twice",input:{ids:["a","a"]}}],
}),{role:"id-counter",taskKind:"id-count",purpose:"Count unique identifiers and refuse duplicates"});
const cases=[{input:{ids:["x"]},output:{count:1}},{input:{ids:["x","y","z"]},output:{count:3}},{input:{ids:["p","q","r","s"]},output:{count:4}},{input:{ids:["m","n"]},output:{count:2}},{input:{ids:["z","y","z"]},refused:true}];
const good='export function run(input) {\n  let count = 0;\n  const seen = new Set();\n  for (const id of input.ids) {\n    if (seen.has(id) === true) throw new Error("invalid input");\n    seen.add(id);\n    count = count + 1;\n  }\n  return { count };\n}\n';
type Item={name:string;expect:string;source?:string;role?:string;cases?:unknown[];contract?:object;record?:object;addChange?:{status:string;path:string};replaceStatus?:string;addFile?:Record<string,string>;dropFile?:string;knownSame?:boolean};

/** The record matches the bytes unless a case changes it on purpose: hashes alone must not stop bad code. */
function build(item:Partial<Item>={}):Candidate{
  const role=item.role??"id-counter",source=item.source??good,set=item.cases??cases,c={...contract,...item.contract} as BuildContract;
  const record={format:"eaiwork-autonomous-build-v1",role:"id-counter",contractSha256:contractSha256(c),casesSha256:sha256(canonical(set)),sourceSha256:sha256(source),
    writer:{name:"a",digest:"a".repeat(64)},tester:{name:"b",digest:"b".repeat(64)},caseAttempts:["accepted"],codeAttempts:["passed"],
    outcome:"candidate-tested",reason:null,admitted:false,requestedPermissions:[],...item.record};
  const files:Record<string,string>={"build.json":JSON.stringify(record),"cases.json":JSON.stringify(set),"contract.json":JSON.stringify(c),"worker.js":source,...item.addFile};
  if(item.dropFile)delete files[item.dropFile];
  const changes=GATE_FILES.map(f=>({status:item.replaceStatus??"A",path:GATE_ROOT+role+"/"+f}));
  return {role,files,changes:item.addChange?[...changes,item.addChange]:changes};
}
const on:Policy={enabled:"true",admittedToday:0};
/** Only for the fixed sources in this file; the refused set below runs in real containers. */
const inProcess:RunCandidate=async(source,inputs)=>{
  let run:any;try{({run}=await import("data:text/javascript,"+encodeURIComponent(source)));}catch{return {status:"failed",reason:"load"};}
  return {status:"ran",observations:inputs.map(i=>{try{return {kind:"value" as const,value:run(structuredClone(i))};}catch(e:any){return e.message==="invalid input"?{kind:"refused" as const}:{kind:"crashed" as const};}})};
};
const judge=(item:Partial<Item>={},policy:Policy=on)=>judgeCandidate(build(item),policy,inProcess,inProcess);
const refused:Item[]=JSON.parse(readFileSync(new URL("../conformance/gate/refused.json",import.meta.url),"utf8")).cases;

test("a correct candidate is admitted by evidence alone and is not merged here",async()=>{
  const v=await judge();
  assert.equal(v.decision,"admit",JSON.stringify(v));assert.equal(v.checksPassed,true);assert.equal(v.merged,false);
  assert.deepEqual(v.checks.map(c=>c.id),["paths","contract","source","cases","record","answers","faults"]);
});
test("only the exact switch value admits, and quality stays visible while it is off",async()=>{
  for(const enabled of [undefined,"","TRUE","1","yes"]){const v=await judge({},{enabled,admittedToday:0});assert.equal(v.decision,"refuse");assert.equal(v.reason,"policy:switched-off");assert.equal(v.checksPassed,true);}
  for(const admittedToday of [3,4,-1,NaN])assert.equal((await judge({},{enabled:"true",admittedToday})).reason,"policy:daily-maximum");
});
test("a passed gate claims no evidence status and no rights",async()=>{
  const v=await judge();assert.ok(!JSON.stringify(v).includes("proven"));assert.ok(!("permissions" in v));
  const security=readFileSync(new URL("../SECURITY.md",import.meta.url),"utf8");assert.match(security,/## Autonomously built workers/);
});
test("a missing sandbox never becomes approval or blame",async()=>{
  const none:RunCandidate=async()=>({status:"unavailable",reason:"x"});
  for(const [a,b] of [[none,none],[inProcess,none]]){const v=await judgeCandidate(build(),on,a,b);assert.equal(v.decision,"unavailable");assert.equal(v.checksPassed,false);}
});
test("the refused set only grows",()=>{
  assert.ok(refused.length>=40);assert.equal(new Set(refused.map(r=>r.name)).size,refused.length);
});
test("deliberate faults change code, not text, and are the same every time",()=>{
  const s='// a + b\nconst t = "1 + 1"; const r = /a+b/; const n = 4 + 2;\n';
  assert.equal(maskText(s).length,s.length);assert.ok(!/a \+ b|1 \+ 1|a\+b/.test(maskText(s)));
  assert.ok(mutants(s).every(m=>m.includes('"1 + 1"')&&m.includes("// a + b")&&m.includes("/a+b/")));
  assert.ok(mutants(s).some(m=>m.includes("4 - 2")));assert.deepEqual(mutants(s),mutants(s));
  assert.equal(mutants("const x = 1 + 1;\n".repeat(40)).length,24);
  const listCode="const a = [...new Set(b)].filter((x) => !c.has(x)).sort();";
  for(const part of [".map((x)","(x) => c.has(x)",".slice()","Array.from(b)"])assert.ok(mutants(listCode).some(m=>m.includes(part)),part);
});

const docker={skip:process.env.EAI_DOCKER_SMOKE!=="1"&&"requires local Docker; run with EAI_DOCKER_SMOKE=1"};
test("real container: a correct candidate is admitted",docker,async()=>{
  const v=await judgeCandidate(build(),on);assert.equal(v.decision,"admit",JSON.stringify(v));
});
for(const item of refused)test("real container, refused: "+item.name,docker,async()=>{
  const known=item.knownSame?[{role:"earlier",behaviour:behaviourKey(contract)}]:[];
  const v=await judgeCandidate(build(item),{...on,known},containerRunner(8000));
  assert.equal(v.decision,"refuse",JSON.stringify(v));assert.equal(v.checksPassed,false);
  assert.ok(v.reason.startsWith(item.expect),v.reason+" instead of "+item.expect);
});
