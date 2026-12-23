import {test} from "node:test";
import assert from "node:assert/strict";
import {canonical,parseBuildContract,shapeProblem} from "../packages/operations/src/build-contract.ts";
import {autonomousAssignments,buildCandidate,contractCases,generateInputs,normalizeModule,parseCases} from "../packages/operations/src/autonomous-builder.ts";
import {checkCandidate,readObservations,runInContainer,sourceProblem,type RunCandidate} from "../packages/operations/src/isolated-candidate.ts";

const contract=parseBuildContract(JSON.stringify({
  input:{type:"object",properties:{ids:{type:"array",items:{type:"string",maxLength:20},maxItems:20}}},
  output:{type:"object",properties:{count:{type:"integer",min:0,max:20}}},
  examples:[{name:"none",input:{ids:[]},output:{count:0}},{name:"one",input:{ids:["a"]},output:{count:1}},{name:"two",input:{ids:["a","b"]},output:{count:2}}],
  refusals:[{name:"same id twice",input:{ids:["a","a"]}}],
}),{role:"id-counter",taskKind:"id-count",purpose:"Count unique identifiers and refuse duplicates"});
const cases={cases:[{input:{ids:["x"]},output:{count:1}},{input:{ids:["x","y","z"]},output:{count:3}},{input:{ids:["p","q","r","s"]},output:{count:4}},{input:{ids:["z","y","z"]},refused:true}]};
const good='export function run(input) {\n  if (new Set(input.ids).size !== input.ids.length) throw new Error("invalid input");\n  return { count: input.ids.length };\n}\n';
/** Written differently on purpose: the tester's own version of the same rule. */
const second='export function run(input) {\n  const seen = new Set();\n  for (const id of input.ids) {\n    if (seen.has(id)) throw new Error("invalid input");\n    seen.add(id);\n  }\n  return { count: seen.size };\n}\n';
const table='export function run(input) {\n  if (input.ids[0] === input.ids[1] && input.ids.length) throw new Error("invalid input");\n  return { count: Math.min(input.ids.length, 2) };\n}\n';
/** Only for the fixed sources in this file. Unknown code always goes to a container. */
const inProcess:RunCandidate=async(source,inputs)=>{
  const {run}=await import("data:text/javascript,"+encodeURIComponent(source));
  return {status:"ran",observations:inputs.map(i=>{try{return {kind:"value" as const,value:run(structuredClone(i))};}catch(e:any){return e.message==="invalid input"?{kind:"refused" as const}:{kind:"crashed" as const};}})};
};
const author=(digest:string,answers:string[],log:string[]=[])=>({name:"m-"+digest,digest,ask:async(r:{user:string;attempt:number})=>{log.push(r.user);return answers[Math.min(r.attempt,answers.length)-1];}});
const code=(c:string)=>JSON.stringify({code:c});

test("a new role without a recipe becomes a tested candidate, never an admitted worker",async()=>{
  const b=await buildCandidate({contract,writer:author("w",[code(good)]),tester:author("t",[code(second)]),run:inProcess});
  assert.equal(b.record.outcome,"candidate-tested");assert.equal(b.record.admitted,false);assert.equal(b.source,good);
  assert.match(b.record.sourceSha256!,/^[a-f0-9]{64}$/);
});
test("the writer never sees the tester's cases, even after failing them",async()=>{
  const log:string[]=[];
  const b=await buildCandidate({contract,writer:author("w",[code(table),code(good)],log),tester:author("t",[code(second)]),run:inProcess});
  assert.match(b.record.codeAttempts[0],/^wrong-answer:\d+-of-\d+:wrong-value-\d+$/);assert.equal(b.record.codeAttempts[1],"passed");
  assert.match(log[1],/all examples pass, but \d+ other cases do not/);
  for(const c of b.cases!)assert.ok(!log[1].includes(canonical(c.input)));
});
test("the writer does hear which contract example failed",async()=>{
  const log:string[]=[];
  await buildCandidate({contract,writer:author("w",[code(good.replace("input.ids.length }","1 }")),code(good)],log),tester:author("t",[code(second)]),run:inProcess});
  assert.match(log[1],/for input \{"ids":\[\]\} count must be 0 but was 1/);
  assert.ok(log[1].includes("return { count: 1 }"),"the author gets its own code back");assert.ok(!log[1].includes("seen.add(id)"),"never the other author's code");
});
test("building stops after three attempts and keeps no source",async()=>{
  const b=await buildCandidate({contract,writer:author("w",[code(table)]),tester:author("t",[code(second)]),run:inProcess});
  assert.equal(b.record.outcome,"refused");assert.equal(b.record.reason,"attempts-exhausted");assert.equal(b.record.codeAttempts.length,3);assert.equal(b.source,null);
});
test("one model may not write and test, and a broken sandbox is not a failed attempt",async()=>{
  await assert.rejects(buildCandidate({contract,writer:author("same",[code(good)]),tester:author("same",[code(second)]),run:inProcess}),/different models/);
  await assert.rejects(buildCandidate({contract,writer:author("w",[code(good)]),tester:author("t",[code(second)]),run:async()=>({status:"unavailable",reason:"x"})}),/sandbox unavailable/);
});
test("a tester that breaks the contract, or crashes on new input, provides no cases",async()=>{
  const wrong=await buildCandidate({contract,writer:author("w",[code(good)]),tester:author("t",[code(good.replace("input.ids.length }","7 }"))]),run:inProcess});
  assert.equal(wrong.record.reason,"no-valid-cases");assert.deepEqual(wrong.record.codeAttempts,[]);
  const fragile=second.replace("  return","  if (seen.size > 2) return input.missing.field;\n  return");
  const crash=await buildCandidate({contract,writer:author("w",[code(good)]),tester:author("t",[code(fragile),code(second)]),run:inProcess});
  assert.match(crash.record.caseAttempts[0],/crashes on a new input/);assert.equal(crash.record.outcome,"candidate-tested");
});
test("only the module wrapper is repaired; forbidden code stays refused",()=>{
  const want="export function run(input) {\n  return { count: 1 };\n}\n",body="\n  return { count: 1 };\n}";
  for(const form of ["function run(input) {"+body,"export default function run(input) {"+body,"const run = (input) => {"+body,"export const run = input => {"+body,
    "function run(input) {"+body+"\nmodule.exports = { run };","function run(input) {"+body+"\nexport default run;","```js\nfunction run(input) {"+body+"\n```"])
    assert.equal(normalizeModule(form).replace(/\};?\n$/,"}\n"),want,form);
  assert.match(normalizeModule("function run({ ids }) {"+body),/^export function run\(input\) \{\n  const \{ ids \} = input;/);
  assert.equal(sourceProblem(normalizeModule("import fs from 'fs';\nfunction run(input) {"+body)),"imports");
  assert.equal(sourceProblem(normalizeModule("function other(input) {"+body)),"one-export-run-input");
});
test("two versions that disagree produce no candidate",async()=>{
  const b=await buildCandidate({contract,writer:author("w",[code(good)]),tester:author("t",[code(table)]),run:inProcess});
  assert.equal(b.record.reason,"attempts-exhausted");assert.equal(b.source,null);
});
test("new inputs fit the shape, differ from the examples and are the same every time",()=>{
  const inputs=generateInputs(contract),known=new Set(contractCases(contract).map(c=>canonical(c.input)));
  assert.equal(inputs.length,12);assert.deepEqual(generateInputs(contract),inputs);
  for(const i of inputs){assert.equal(shapeProblem(contract.input,i),null);assert.ok(!known.has(canonical(i)));}
  assert.equal(new Set(inputs.map(canonical)).size,12);
});
test("test cases are bounded data that cannot repeat examples or invent rules",()=>{
  const parse=(x:unknown,c=contract)=>()=>parseCases(JSON.stringify({cases:x}),c);
  assert.equal(parse(cases.cases)().length,4);
  assert.throws(parse(cases.cases.slice(1)),/4-to-12/);
  assert.throws(parse([{input:{ids:["a"]},output:{count:1}},...cases.cases]),/duplicate-input/);
  assert.throws(parse([{input:{ids:"a"},output:{count:1}},...cases.cases]),/array-required/);
  assert.throws(parse(cases.cases,{...contract,refusals:[]}),/contract-has-no-refusals/);
  assert.throws(parse(cases.cases.map(c=>({...c,run:"x"}))),/fields/);
});
test("candidate source is one pure function; reaching further is refused before it runs",()=>{
  assert.equal(sourceProblem(good),null);
  for(const [add,why] of [["const a = Date.now();","unstable-result"],["import fs from 'node:fs';","imports"],["fetch('x');","network"],["let seen = 0;","module-state"],
    ["const g = globalThis;","host-object"],["const p = process.env;","host-object"],["const f = (()=>{}).constructor;","host-object"],["export const x = 1;","one-export-run-input"],["async function f() {}","asynchronous"]])
    assert.equal(sourceProblem(add+"\n"+good),why,add);
  assert.equal(sourceProblem(good+"/*"+"x".repeat(17000)+"*/"),"too-long");
});
test("only one well-formed answer per input counts",()=>{
  assert.equal(readObservations('{"value":1}\n{"refused":true}\n',2).status,"ran");
  for(const [out,n] of [["",1],['{"value":1}\n',2],['{"value":1}\n{"value":1}\n',1],['{"value":1}',1],['ok\n',1],['{"value":1,"refused":true}\n',1],["null\n",1]] as const)
    assert.equal(readObservations(out,n).status,"failed",out);
});
test("answers that depend on order or memory are refused",async()=>{
  let calls=0;const run:RunCandidate=async(_s,inputs)=>{const r=await inProcess(good,inputs);if(++calls===2&&r.status==="ran")r.observations[0]={kind:"value",value:{count:9}};return r;};
  assert.equal((await checkCandidate(contract,good,contractCases(contract),run)).reason,"unstable-answer");
});
test("open assignments are missing pure roles only",()=>{
  const ids=autonomousAssignments().map(a=>a.role);
  assert.ok(ids.length>0);assert.ok(ids.includes("schema-check"));
  for(const id of ["resource-planner","websearch","mission-planner"])assert.ok(!ids.includes(id),id);
});

const docker={skip:process.env.EAI_DOCKER_SMOKE!=="1"&&"requires local Docker; run with EAI_DOCKER_SMOKE=1"};
const all=[...contractCases(contract),...parseCases(JSON.stringify(cases),contract)];
test("real container: a correct worker passes",docker,async()=>{
  assert.deepEqual((await checkCandidate(contract,good,all)).status,"passed");
});
test("real container: the isolation holds without the source check",docker,async()=>{
  const inputs=[{ids:[]}],probe=async(body:string)=>runInContainer("import fs from 'node:fs';\nexport function run(input) {"+body+"}\n",inputs);
  const value=async(body:string)=>{const r=await probe(body);assert.equal(r.status,"ran",JSON.stringify(r));return (r as any).observations[0];};
  assert.equal((await value("fs.writeFileSync('/work/x','1');return 1;")).kind,"crashed");
  assert.equal((await value("fs.writeFileSync('/tmp/x','1');return 1;")).kind,"crashed");
  assert.deepEqual((await value("return fs.readdirSync('/work').sort();")).value,["package.json","runner.js","worker.js"]);
  assert.deepEqual((await value("return Object.keys(process.env).filter(k=>/TOKEN|SECRET|GITHUB|EAI/.test(k));")).value,[]);
  assert.deepEqual((await value("return fs.readdirSync('/sys/class/net').filter(n=>!/^(lo|tunl0|sit0|ip6tnl0|gre0|gretap0|erspan0|ip_vti0|ip6_vti0|ip6gre0)$/.test(n));")).value,[]);
  assert.deepEqual(await probe("process.exit(0);"),{status:"failed",reason:"no-answer"});
  assert.deepEqual(await probe("fs.writeSync(1,'{\"value\":{\"count\":0}}\\n');return {count:0};"),{status:"failed",reason:"no-answer"});
  assert.deepEqual(await probe("for(;;)fs.writeSync(1,'x'.repeat(9999));"),{status:"failed",reason:"too-much-output"});
  assert.deepEqual(await probe("for(;;);"),{status:"failed",reason:"timeout"});
});
