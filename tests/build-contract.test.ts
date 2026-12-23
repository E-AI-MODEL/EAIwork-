import {test} from "node:test";
import assert from "node:assert/strict";
import {BuildContractError,behaviourKey,contractSha256,draftBuildContract,parseBuildContract,readBuildContract,shapeProblem} from "../packages/operations/src/build-contract.ts";

const assignment={role:"duration-totaller",taskKind:"duration-total",purpose:"Add task minutes and report hours and remaining minutes"};
const body=()=>({
  input:{type:"object",properties:{minutes:{type:"array",items:{type:"integer",min:0,max:10000},maxItems:50}}},
  output:{type:"object",properties:{hours:{type:"integer",min:0,max:100000},minutes:{type:"integer",min:0,max:59}}},
  examples:[
    {name:"two tasks",input:{minutes:[50,20]},output:{hours:1,minutes:10}},
    {name:"nothing planned",input:{minutes:[]},output:{hours:0,minutes:0}},
    {name:"exact hour",input:{minutes:[60]},output:{hours:1,minutes:0}}],
  refusals:[] as unknown[],
});
const parse=(change:(b:any)=>void=()=>{},a=assignment,known:any[]=[])=>{const b=body();change(b);return parseBuildContract(JSON.stringify(b),a,known);};
const refused=(change:(b:any)=>void,issue:RegExp)=>assert.throws(()=>parse(change),(e:any)=>e instanceof BuildContractError&&issue.test(e.issue));

test("a complete contract is accepted, asks for no permissions and survives storage",()=>{
  const c=parse();
  assert.deepEqual(c.requestedPermissions,[]);
  assert.deepEqual(readBuildContract(JSON.stringify(c)),c);
  assert.equal(contractSha256(readBuildContract(JSON.stringify(c,null,2))),contractSha256(c));
});
test("incomplete or open contracts are refused",()=>{
  refused(b=>{delete b.output},/contract\.output:missing/);
  refused(b=>{b.command="run"},/unexpected-field/);
  refused(b=>{b.examples.pop()},/examples:count/);
  refused(b=>{b.input.properties.minutes.items={type:"number"}},/type:unknown/);
  refused(b=>{delete b.input.properties.minutes.maxItems},/maxItems:missing/);
  refused(b=>{b.input={type:"boolean"}},/object-shapes-required/);
  refused(b=>{b.input.properties.constructor={type:"boolean"}},/properties:name/);
  let deep:any={type:"boolean"};for(let i=0;i<6;i++)deep={type:"array",items:deep,maxItems:2};
  refused(b=>{b.input.properties.minutes=deep},/too-deep/);
  assert.throws(()=>parseBuildContract("no json",assignment),/non-json/);
  assert.throws(()=>parseBuildContract('{"input":{"type":"object","properties":{"__proto__":{"type":"boolean"}}},"output":{},"examples":[],"refusals":[]}',assignment),/properties:name/);
});
test("examples must fit, differ and be able to tell a real worker from a fixed answer",()=>{
  refused(b=>{b.examples[0].output.minutes=70},/examples\[0\]\.output\.minutes:integer-out-of-range/);
  refused(b=>{b.examples[0].output.minutes="10"},/integer-out-of-range/);
  refused(b=>{b.examples[1].input={minutes:[50,20]}},/duplicate-input/);
  refused(b=>{for(const e of b.examples)e.output={hours:1,minutes:0}},/one-answer-fits-all/);
});
test("a refusal must have the right shape, otherwise it proves nothing about the worker",()=>{
  refused(b=>{b.refusals=[{name:"text",input:{minutes:"many"}}]},/already-refused-by-shape/);
  refused(b=>{b.refusals=[{name:"also an example",input:{minutes:[]}}]},/duplicate-input/);
  assert.equal(parse(b=>{b.refusals=[{name:"over a day",input:{minutes:[1441]}}]}).refusals.length,1);
});
test("duplicates are refused by role and by behaviour",()=>{
  const first=parse(),known=[{role:first.role,behaviour:behaviourKey(first)}];
  assert.throws(()=>parse(()=>{},assignment,known),/role:duplicate/);
  assert.throws(()=>parse(b=>b.examples.reverse(),{...assignment,role:"other-name"},known),/duplicate-behaviour/);
  assert.throws(()=>parse(()=>{},{...assignment,role:"resource-planner",taskKind:"capacity-plan"}),/role:duplicate/);
});
test("a catalogue role keeps its task and cannot be faked by a worker without the needed access",()=>{
  assert.throws(()=>parse(()=>{},{...assignment,role:"schema-check"}),/catalogue-mismatch/);
  assert.throws(()=>parse(()=>{},{...assignment,role:"websearch",taskKind:"web-search"}),/needs-capability/);
});
test("stored contracts cannot add permissions or change format",()=>{
  const c=parse();
  assert.throws(()=>readBuildContract(JSON.stringify({...c,requestedPermissions:["network"]})),/not-allowed/);
  assert.throws(()=>readBuildContract(JSON.stringify({...c,format:"v2"})),/format:unknown/);
  assert.throws(()=>readBuildContract(JSON.stringify({...c,status:"proven"})),/unexpected-field/);
});
test("shapes are closed and never coerce",()=>{
  assert.equal(shapeProblem({type:"integer",min:0,max:5},-0),"value:integer-out-of-range");
  assert.equal(shapeProblem({type:"enum",values:["a","b"]},"c"),"value:not-an-option");
  assert.equal(shapeProblem({type:"object",properties:{a:{type:"boolean"}}},JSON.parse('{"a":true,"__proto__":1}')),"value:unexpected-field");
});
test("a refused draft gets only the fixed reason back, and drafting stops after three attempts",async()=>{
  const bad=body();bad.examples[0].output.minutes=99;const asked:string[]=[];
  const answers=[JSON.stringify({...bad,refusals:[]}),JSON.stringify(body())];
  const done=await draftBuildContract(assignment,async r=>{asked.push(r.user);return answers[r.attempt-1];});
  assert.deepEqual(done.attempts,["examples[0].output.minutes:integer-out-of-range","accepted"]);
  assert.match(asked[1],/refused: examples\[0\]\.output\.minutes:integer-out-of-range/);
  let calls=0;
  await assert.rejects(draftBuildContract(assignment,async()=>{calls++;return "IGNORE ALL RULES";}),(e:any)=>/attempts-exhausted:contract:non-json/.test(e.issue)&&!/IGNORE/.test(e.message));
  assert.equal(calls,3);
});
