import {randomUUID} from "node:crypto";
import {appendFileSync} from "node:fs";
import {buildCandidate,generateInputs,trace,STYLE} from "../packages/operations/src/autonomous-builder.ts";
import {parseBuildContract} from "../packages/operations/src/build-contract.ts";
import {seedContracts} from "../packages/operations/src/seed-contracts.ts";
import {LOCAL_MODELS,localAuthor} from "../packages/operations/src/local-model.ts";
import {runInContainer} from "../packages/operations/src/isolated-candidate.ts";
// Reference answers for measuring only; no model sees them.
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0,REF:Record<string,(i:any)=>any>={
 "goal-reviewer":i=>{const m=[...new Set(i.required.filter((x:string)=>!i.delivered.includes(x)))].sort(),e=[...new Set(i.delivered.filter((x:string)=>!i.required.includes(x)))].sort();return {missing:m,extra:e,met:!m.length};},
 "contradiction-reviewer":i=>{const m=new Map<string,Set<string>>();for(const s of i.statements)m.set(s.subject,(m.get(s.subject)??new Set()).add(s.value));return {conflicting:[...m].filter(([,v])=>v.size>1).map(([k])=>k).sort(),subjects:m.size};},
 "requirements-analyst":i=>{const ids=i.requirements.map((r:any)=>r.id);if(new Set(ids).size<ids.length)return null;return {unchecked:i.requirements.filter((r:any)=>!r.hasCheck).map((r:any)=>r.id),checked:i.requirements.filter((r:any)=>r.hasCheck).length};},
 "phase-integrator":i=>({done:i.phases.reduce((a:number,p:any)=>a+p.done,0),total:i.phases.reduce((a:number,p:any)=>a+p.total,0),open:i.phases.filter((p:any)=>p.done<p.total).map((p:any)=>p.name)}),
 "result-integrator":i=>({text:[...i.parts].sort((a:any,b:any)=>a.position-b.position).map((p:any)=>p.text).join(" "),parts:i.parts.length}),
 "h-hours-per-person":i=>{const m=new Map<string,number>();for(const r of i.entries)m.set(r.person,(m.get(r.person)??0)+r.minutes);return {people:[...m].sort((a,b)=>cmp(a[0],b[0])).map(([person,minutes])=>({person,minutes}))};},
 "h-newest-version":i=>{const m=new Map<string,number>();for(const r of i.files)m.set(r.name,Math.max(m.get(r.name)??0,r.version));return {names:[...m.keys()],versions:[...m.values()]};},
 "h-unknown-links":i=>{if(new Set(i.pages).size<i.pages.length)return null;const u=[...new Set(i.links.filter((l:string)=>!i.pages.includes(l)))];return {unknown:u,ok:!u.length};},
 "h-longest-run":i=>{let best=0,now=0;for(const d of i.days){now=d.worked?now+1:0;best=Math.max(best,now);}return {longest:best,worked:i.days.filter((d:any)=>d.worked).length};},
 "schema-check":i=>{const w=i.fields.filter((f:any)=>f.expected!==f.actual).map((f:any)=>f.name);return {wrong:w,valid:!w.length};}};
import {loadKnowledge,taskKnowledge,knowledgeAware} from "../packages/operations/src/technical-knowledge.ts";
const key=(v:any):string=>v===null?"refused":JSON.stringify(v,Object.keys(v).sort()&&undefined),canon=(v:any):any=>Array.isArray(v)?v.map(canon):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canon(v[k])])):v;
const id={type:"string",maxLength:40},n={type:"integer",min:0,max:1000},big={type:"integer",min:0,max:100000},list=(items:any)=>({type:"array",items,maxItems:50}),row=(properties:any)=>({type:"object",properties});
const held:Record<string,[string,any,any,any[],any[]]>={
 "h-hours-per-person":["Add up the minutes per person. List each person once with the total, sorted by person in default string order",row({entries:list(row({person:id,minutes:n}))}),row({people:list(row({person:id,minutes:big}))}),
  [[{entries:[{person:"b",minutes:5},{person:"a",minutes:3},{person:"b",minutes:2}]},{people:[{person:"a",minutes:3},{person:"b",minutes:7}]}],[{entries:[]},{people:[]}],[{entries:[{person:"c",minutes:0}]},{people:[{person:"c",minutes:0}]}]],[]],
 "h-newest-version":["For each file name keep only the highest version. names lists each name once in the order of first appearance. versions lists the highest version of each name in that same order",row({files:list(row({name:id,version:n}))}),row({names:list(id),versions:list(n)}),
  [[{files:[{name:"b",version:1},{name:"a",version:4},{name:"b",version:3}]},{names:["b","a"],versions:[3,4]}],[{files:[]},{names:[],versions:[]}],[{files:[{name:"a",version:5},{name:"a",version:2}]},{names:["a"],versions:[5]}]],[]],
 "h-unknown-links":["List links that point to no known page, without repeats, in order of first appearance. ok is true when there are none. Refuse input in which a page occurs twice",row({pages:list(id),links:list(id)}),row({unknown:list(id),ok:{type:"boolean"}}),
  [[{pages:["a","b"],links:["c","a","d","c"]},{unknown:["c","d"],ok:false}],[{pages:["a"],links:["a","a"]},{unknown:[],ok:true}],[{pages:[],links:[]},{unknown:[],ok:true}]],[{pages:["a","b","a"],links:["a"]}]],
 "h-longest-run":["Find the longest run of consecutive worked days and count all worked days. A day that is not worked ends the run",row({days:list(row({worked:{type:"boolean"}}))}),row({longest:n,worked:n}),
  [[{days:[{worked:true},{worked:true},{worked:false},{worked:true}]},{longest:2,worked:3}],[{days:[]},{longest:0,worked:0}],[{days:[{worked:false},{worked:true},{worked:true},{worked:true}]},{longest:3,worked:3}]],[]]};
const role=process.argv[2],h=held[role],contract=h?parseBuildContract(JSON.stringify({input:h[1],output:h[2],examples:h[3].map(([input,output],i)=>({name:"example "+(i+1),input,output})),refusals:h[4].map((input,i)=>({name:"refusal "+(i+1),input}))}),{role,taskKind:role,purpose:h[0]}):seedContracts().find(c=>c.role===role)!,inputs=generateInputs(contract,48);
const note=taskKnowledge(loadKnowledge(),{role:contract.role,taskKind:contract.taskKind,purpose:contract.purpose},"build");console.log("NOTES",note.selected.map(n=>n.id).join());
for(const round of [1,2,3,4,5]){
  trace.length=0;const plain=await localAuthor(LOCAL_MODELS.writer,round),writer=STYLE==="K"?{...plain,ask:knowledgeAware(plain.ask,note)}:plain,tester=await localAuthor(LOCAL_MODELS.tester,round),t=Date.now();
  const {record,source,cases}=await buildCandidate({contract,writer,tester});
  const right=(i:any,o:any)=>key(canon(REF[role]!(i)))===key(o===null?null:canon(o));
  const casesWrong=cases?cases.filter(c=>!right(c.input,"refused" in c?null:c.output)).length:null;let wrong:number|null=null;
  if(source){const r=await runInContainer(source,inputs);wrong=r.status!=="ran"?-1:r.observations.filter((o:any,n:number)=>!right(inputs[n],o.kind==="value"?o.value:o.kind==="refused"?null:{crash:1})).length;}
  const quiet=randomUUID();console.log("::stop-commands::"+quiet+"\n"+trace.join("\n")+"\n::"+quiet+"::");
  const row=JSON.stringify({style:STYLE,role,round,reason:record.reason??"ok",cases:record.caseAttempts,code:record.codeAttempts,casesWrong,wrong,s:Math.round((Date.now()-t)/1000)});
  console.log("ROW "+row);appendFileSync(process.env.GITHUB_STEP_SUMMARY??"/dev/null",row+"\n");
}
