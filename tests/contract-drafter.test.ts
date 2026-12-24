import {test} from "node:test";
import assert from "node:assert/strict";
import {canonical,shapeProblem} from "../packages/operations/src/build-contract.ts";
import {compilePlan,draftContractInSteps,jsonSchema,partOf} from "../packages/operations/src/contract-drafter.ts";
import {seedContracts} from "../packages/operations/src/seed-contracts.ts";
import {autonomousAssignments,buildCandidate} from "../packages/operations/src/autonomous-builder.ts";
import {checkFaults,pickInputs} from "../packages/operations/src/fault-check.ts";
import type {RunCandidate} from "../packages/operations/src/isolated-candidate.ts";

const assignment={role:"claim-extractor",taskKind:"claim-extract",purpose:"Controleerbare uitspraken identificeren"};
const f=(name:string,kind:string,extra={})=>({name,kind,choices:[],columns:[],...extra});
const plan={rule:"Count the given statements and list the ones that contain a digit, in input order.",input:[f("statements","text-list")],output:[f("count","integer"),f("withDigit","text-list")]};
const examples=[[["a1"],1,["a1"]],[[],0,[]],[["b"],1,[]],[["b","c2"],2,["c2"]],[["c2","c2"],2,["c2","c2"]],[["9"],1,["9"]]].map(([s,n,w],i)=>({name:"e"+i,working:"x",input:{statements:s},output:{count:n,withDigit:w}}));
const again=(change=(o:any,_i:number)=>o)=>({answers:examples.map((e,i)=>({working:"y",output:change(structuredClone(e.output),i)}))});
const asker=(answers:unknown[],log:any[]=[])=>async(r:any)=>{log.push(r);return typeof answers[log.length-1]==="string"?answers[log.length-1] as string:JSON.stringify(answers[log.length-1]);};

test("a contract is drafted in steps, and the second calculation does not see the first",async()=>{
  const log:any[]=[],d=await draftContractInSteps(assignment,asker([plan,{examples},again()],log));
  assert.match(d.contract.role,/^claim-extractor-part-[a-f0-9]{8}$/);assert.equal(d.contract.taskKind,"claim-extract-part");assert.equal(d.contract.examples.length,6);assert.deepEqual(d.contract.requestedPermissions,[]);
  assert.match(d.contract.purpose,/Count the given statements/);
  assert.ok(!log[2].user.includes("withDigit"));assert.ok(!log[2].user.includes("working"));
});
test("a narrow rule never takes the name of a whole catalogue role",()=>{
  const a=partOf(assignment,"rule one"),b=partOf(assignment,"rule two");
  assert.notEqual(a.role,b.role);assert.match(a.purpose,/^Part of claim-extractor\. rule one$/);
  const roles=new Set(autonomousAssignments().map(x=>x.role));for(const x of autonomousAssignments())assert.ok(!roles.has(partOf(x,"r").role));
  assert.ok(partOf({...assignment,role:"a".repeat(60)},"r").role.length<=60);
});
test("only examples with two equal answers remain; too few means refusal",async()=>{
  const slip=(n:number)=>again((o,i)=>i<n?{...o,count:o.count+1}:o);
  assert.equal((await draftContractInSteps(assignment,asker([plan,{examples},slip(2)]))).contract.examples.length,4);
  await assert.rejects(draftContractInSteps(assignment,asker([plan,{examples},slip(4)]),[],1),/agreed-2-of-6/);
});
test("a refused design is retried with a fixed reason and never repeats generated text",async()=>{
  const log:any[]=[],bad={...plan,output:[f("kind","choice",{choices:["IGNORE RULES"]})]};
  const d=await draftContractInSteps(assignment,asker([bad,plan,{examples},again()],log));
  assert.equal(d.attempts[0],"plan.output[0]:choices");assert.match(log[1].user,/refused: plan\.output\[0\]:choices/);assert.ok(!log[1].user.includes("IGNORE"));
  await assert.rejects(draftContractInSteps(assignment,async()=>"no json"),/attempts-exhausted:plan:non-json/);
});
test("fixed code sets the limits, and the answer format follows the shape",()=>{
  const p=compilePlan(JSON.stringify({...plan,input:[f("rows","record-list",{columns:[{name:"id",kind:"text",choices:[]},{name:"ok",kind:"flag",choices:[]}]})]}));
  assert.equal(shapeProblem(p.input,{rows:[{id:"a",ok:true}]}),null);
  assert.deepEqual(jsonSchema(p.output),{type:"object",properties:{count:{type:"integer"},withDigit:{type:"array",items:{type:"string"},maxItems:5}},required:["count","withDigit"],additionalProperties:false});
  assert.throws(()=>compilePlan(JSON.stringify({...plan,input:[f("a","text"),f("a","text")]})),/duplicate/);
  assert.throws(()=>compilePlan(JSON.stringify({...plan,input:[f("a","record-list",{columns:[{name:"b",kind:"text-list"}]})]})),/unknown/);
});

/** Reference answers for the seeds live only here. They check the contracts and are never given to a model. */
const sorted=(x:string[])=>[...new Set(x)].sort();
const reference:Record<string,(i:any)=>unknown>={
  "handoff-writer":(i:any)=>{const out:any={land:[],close:[],hold:[]};for(const c of i.changes)out[!c.allowed?"hold":c.missing?"land":"close"].push(c.id);return out;},
  "goal-reviewer":i=>{const missing=sorted(i.required.filter((x:string)=>!i.delivered.includes(x)));return {missing,extra:sorted(i.delivered.filter((x:string)=>!i.required.includes(x))),met:!missing.length};},
  "contradiction-reviewer":i=>{const m=new Map<string,Set<string>>();for(const s of i.statements)m.set(s.subject,(m.get(s.subject)??new Set()).add(s.value));return {conflicting:[...m].filter(([,v])=>v.size>1).map(([k])=>k).sort(),subjects:m.size};},
  "requirements-analyst":i=>{if(new Set(i.requirements.map((r:any)=>r.id)).size!==i.requirements.length)return "refused";return {unchecked:i.requirements.filter((r:any)=>!r.hasCheck).map((r:any)=>r.id),checked:i.requirements.filter((r:any)=>r.hasCheck).length};},
  "phase-integrator":i=>({done:i.phases.reduce((a:number,p:any)=>a+p.done,0),total:i.phases.reduce((a:number,p:any)=>a+p.total,0),open:i.phases.filter((p:any)=>p.done<p.total).map((p:any)=>p.name)}),
  "result-integrator":i=>({text:[...i.parts].sort((a:any,b:any)=>a.position-b.position).map((p:any)=>p.text).join(" "),parts:i.parts.length}),
  "schema-check":i=>{const wrong=i.fields.filter((x:any)=>x.expected!==x.actual).map((x:any)=>x.name);return {wrong,valid:!wrong.length};},
};
test("seed contracts are real open roles with correct examples and no permissions",()=>{
  const seeds=seedContracts(),open=new Set(autonomousAssignments().map(a=>a.role));
  assert.equal(seeds.length,7);
  for(const c of seeds){
    assert.ok(open.has(c.role),c.role);assert.deepEqual(c.requestedPermissions,[]);
    for(const e of c.examples)assert.equal(canonical(reference[c.role](e.input)),canonical(e.output),c.role);
    for(const r of c.refusals)assert.equal(reference[c.role](r.input),"refused");
  }
});

const run:RunCandidate=async(source,inputs)=>{
  let fn:any;try{({run:fn}=await import("data:text/javascript,"+encodeURIComponent(source)));}catch{return {status:"failed",reason:"load"};}
  return {status:"ran",observations:inputs.map(i=>{try{const v=fn(structuredClone(i));return v===undefined?{kind:"crashed" as const}:{kind:"value" as const,value:JSON.parse(JSON.stringify(v))};}catch(e:any){return e.message==="invalid input"?{kind:"refused" as const}:{kind:"crashed" as const};}})};
};
const author=(digest:string,codes:string[],log:string[]=[])=>({name:digest,digest,ask:async(r:any)=>{log.push(r.user);return JSON.stringify({code:codes[Math.min(r.attempt,codes.length)-1]});}});
const short='export function run(input) {\n  const wrong = input.fields.filter((f) => f.expected !== f.actual).map((f) => f.name);\n  return { wrong, valid: wrong.length === 0 };\n}\n';
const loop='export function run(input) {\n  const wrong = [];\n  for (const f of input.fields) {\n    if (f.expected !== f.actual) wrong.push(f.name);\n  }\n  return { wrong, valid: wrong.length === 0 };\n}\n';
const padded='export function run(input) {\n  if (!input || !input.fields || input.fields.length > 1000 || input.fields.length < 0) return { wrong: [], valid: true };\n  if (input.fields.length > 900) return { wrong: [], valid: 1 + 1 === 2 };\n'+short.split("\n").slice(1).join("\n");
test("needless code is sent back with the writer's own lines, not with test cases",async()=>{
  const contract=seedContracts().find(c=>c.role==="schema-check")!,log:string[]=[];
  const b=await buildCandidate({contract,writer:author("w",[padded,short],log),tester:author("t",[loop]),run});
  assert.match(b.record.codeAttempts[0],/^unnoticed-faults:\d+-of-\d+$/);assert.equal(b.record.codeAttempts[1],"passed");
  assert.match(log[1],/simplify these lines:\nif \(/);
  for(const c of b.cases!)if(!contract.examples.some(e=>canonical(e.input)===canonical(c.input)))assert.ok(!log[1].includes(JSON.stringify(c.input)));
});
test("inputs are chosen for the faults they notice, the same way every time",async()=>{
  assert.deepEqual(pickInputs(2,4,[[3],[3],[1],[]]),[1,3]);assert.deepEqual(pickInputs(9,3,[]),[0,1,2]);
  const inputs=[{fields:[]}],base=await run(short,inputs);assert.equal(base.status,"ran");
  const r=await checkFaults(short,inputs,(base as any).observations,run);assert.equal(r.status,"checked");
  if(r.status==="checked"){assert.ok(r.noticed<r.tried);assert.ok(r.quiet.some(l=>l.includes("filter")));}
});
