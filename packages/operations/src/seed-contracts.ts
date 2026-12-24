/**
 * A hand-written head start: narrow contracts for real catalogue roles, without any implementation.
 * Models still have to write and test the code. Each contract covers one mechanical part of its role,
 * not the whole role: it finds unequal values, for example, not contradictions in meaning.
 */
import {parseBuildContract,type BuildContract,type Shape} from "./build-contract.ts";

const id:Shape={type:"string",maxLength:40},count:Shape={type:"integer",min:0,max:1000};
const list=(items:Shape,maxItems=50):Shape=>({type:"array",items,maxItems}),row=(properties:Record<string,Shape>):Shape=>({type:"object",properties});
type Seed={role:string;taskKind:string;purpose:string;input:Shape;output:Shape;examples:[unknown,unknown][];refusals?:unknown[]};
const seeds:Seed[]=[
  {role:"goal-reviewer",taskKind:"goal-review",purpose:["N","Q"].includes(process.env.TRIAL_STYLE??"")?"Compare required and delivered names. missing: each required name that was not delivered. extra: each delivered name that was not required. Both lists hold a name only once, even if the input repeats it, sorted by default string order. met is true when missing is empty, whatever extra holds":"Compare required and delivered item names. missing: required names not delivered. extra: delivered names not required. Both without repeats, sorted by default string order. met is true when nothing is missing",
    input:row({required:list(id),delivered:list(id)}),output:row({missing:list(id),extra:list(id),met:{type:"boolean"}}),
    examples:[[{required:["b","a"],delivered:["a"]},{missing:["b"],extra:[],met:false}],[{required:["a"],delivered:["c","a","b"]},{missing:[],extra:["b","c"],met:true}],
      [{required:[],delivered:[]},{missing:[],extra:[],met:true}],[{required:["z","y","z"],delivered:["x","x"]},{missing:["y","z"],extra:["x"],met:false}]]},
  {role:"contradiction-reviewer",taskKind:"contradiction-review",purpose:"Find subjects that are given two or more different values. Report each such subject once, sorted by default string order, and the number of different subjects seen",
    input:row({statements:list(row({subject:id,value:id}))}),output:row({conflicting:list(id),subjects:count}),
    examples:[[{statements:[{subject:"b",value:"yes"},{subject:"b",value:"no"},{subject:"a",value:"yes"}]},{conflicting:["b"],subjects:2}],[{statements:[{subject:"a",value:"yes"},{subject:"a",value:"yes"}]},{conflicting:[],subjects:1}],
      [{statements:[]},{conflicting:[],subjects:0}],[{statements:[{subject:"c",value:"x"},{subject:"a",value:"x"},{subject:"c",value:"y"},{subject:"a",value:"z"}]},{conflicting:["a","c"],subjects:2}]]},
  {role:"requirements-analyst",taskKind:"requirements-analyze",purpose:"List the ids of requirements without a check, in input order, and count the requirements that have one. Refuse input in which an id occurs twice",
    input:row({requirements:list(row({id,hasCheck:{type:"boolean"}}))}),output:row({unchecked:list(id),checked:count}),
    examples:[[{requirements:[{id:"b",hasCheck:false},{id:"a",hasCheck:false},{id:"c",hasCheck:true}]},{unchecked:["b","a"],checked:1}],[{requirements:[]},{unchecked:[],checked:0}],
      [{requirements:[{id:"a",hasCheck:true},{id:"b",hasCheck:true}]},{unchecked:[],checked:2}]],refusals:[{requirements:[{id:"a",hasCheck:true},{id:"a",hasCheck:false}]}]},
  {role:"phase-integrator",taskKind:"phase-integrate",purpose:"Add up done and total over all phases. open lists, in input order, the names of phases where done is lower than total",
    input:row({phases:list(row({name:id,done:{type:"integer",min:0,max:100},total:{type:"integer",min:0,max:100}}))}),output:row({done:{type:"integer",min:0,max:10000},total:{type:"integer",min:0,max:10000},open:list(id)}),
    examples:[[{phases:[{name:"b",done:1,total:3},{name:"a",done:2,total:2}]},{done:3,total:5,open:["b"]}],[{phases:[]},{done:0,total:0,open:[]}],
      [{phases:[{name:"a",done:4,total:3}]},{done:4,total:3,open:[]}],[{phases:[{name:"c",done:0,total:1},{name:"a",done:0,total:2}]},{done:0,total:3,open:["c","a"]}]]},
  {role:"result-integrator",taskKind:"result-integrate",purpose:"Sort parts by position from low to high and join their texts with one space. Parts with equal position keep their input order. Also report the number of parts",
    input:row({parts:list(row({position:{type:"integer",min:0,max:1000},text:id}),20)}),output:row({text:{type:"string",maxLength:2000},parts:count}),
    examples:[[{parts:[{position:2,text:"b"},{position:1,text:"a"}]},{text:"a b",parts:2}],[{parts:[]},{text:"",parts:0}],
      [{parts:[{position:1,text:"x"},{position:1,text:"a"}]},{text:"x a",parts:2}],[{parts:[{position:10,text:"c"},{position:9,text:"b"},{position:1,text:"a"}]},{text:"a b c",parts:3}]]},
  {role:"schema-check",taskKind:"schema-check",purpose:"Compare the actual kind of each field with the expected kind. wrong lists the names of fields where they differ, in input order. valid is true when wrong is empty",
    input:row({fields:list(row({name:id,expected:{type:"enum",values:["text","number","list"]},actual:{type:"enum",values:["text","number","list","missing"]}}))}),output:row({wrong:list(id),valid:{type:"boolean"}}),
    examples:[[{fields:[{name:"b",expected:"text",actual:"number"},{name:"a",expected:"list",actual:"missing"}]},{wrong:["b","a"],valid:false}],[{fields:[{name:"a",expected:"text",actual:"text"}]},{wrong:[],valid:true}],[{fields:[]},{wrong:[],valid:true}]]},
  {role:"handoff-writer",taskKind:"handoff-write",purpose:"Sort every open change into exactly one list of ids, in input order. hold: changes that are not allowed. close: allowed changes with nothing missing. land: allowed changes with one or more missing",
    input:row({changes:list(row({id,allowed:{type:"boolean"},missing:count}))}),output:row({land:list(id),close:list(id),hold:list(id)}),
    examples:[[{changes:[{id:"c",allowed:true,missing:2},{id:"a",allowed:true,missing:0},{id:"b",allowed:false,missing:3}]},{land:["c"],close:["a"],hold:["b"]}],[{changes:[]},{land:[],close:[],hold:[]}],
      [{changes:[{id:"b",allowed:false,missing:0},{id:"a",allowed:false,missing:1}]},{land:[],close:[],hold:["b","a"]}],[{changes:[{id:"z",allowed:true,missing:1},{id:"y",allowed:true,missing:4}]},{land:["z","y"],close:[],hold:[]}]]},
];
/** Parsed by the same strict rules as a model's contract; being written by a person earns no exception. */
export const seedContracts=():BuildContract[]=>seeds.map(s=>parseBuildContract(JSON.stringify({input:s.input,output:s.output,
  examples:s.examples.map(([input,output],i)=>({name:"example "+(i+1),input,output})),refusals:(s.refusals??[]).map((input,i)=>({name:"refusal "+(i+1),input}))}),
  {role:s.role,taskKind:s.taskKind,purpose:s.purpose}));
