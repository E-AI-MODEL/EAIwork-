/** Build one worker with local models and store the result as data. Never commits, merges or activates. */
import {randomUUID} from "node:crypto";
import {mkdir,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {BuildContractError,canonical,parseBuildContract,type BuildContract} from "../packages/operations/src/build-contract.ts";
import {autonomousAssignments,buildCandidate} from "../packages/operations/src/autonomous-builder.ts";
import {draftContractInSteps} from "../packages/operations/src/contract-drafter.ts";
import {seedContracts} from "../packages/operations/src/seed-contracts.ts";
import {loadKnowledge,taskKnowledge,knowledgeAware} from "../packages/operations/src/technical-knowledge.ts";
import {LOCAL_MODELS,localAuthor} from "../packages/operations/src/local-model.ts";

/** Written by hand, without a worker recipe. It tests the writer apart from the contract drafter. */
const calibration=()=>parseBuildContract(JSON.stringify({
  input:{type:"object",properties:{minutes:{type:"array",items:{type:"integer",min:0,max:10000},maxItems:50}}},
  output:{type:"object",properties:{hours:{type:"integer",min:0,max:100000},minutes:{type:"integer",min:0,max:59}}},
  examples:[{name:"two tasks",input:{minutes:[50,20]},output:{hours:1,minutes:10}},
    {name:"nothing planned",input:{minutes:[]},output:{hours:0,minutes:0}},
    {name:"exact hour",input:{minutes:[60]},output:{hours:1,minutes:0}}],refusals:[],
}),{role:"duration-totaller",taskKind:"duration-total",purpose:"Add all task minutes and report the total as whole hours plus the remaining minutes"});

const [mode,round,out,role]=process.argv.slice(2);
if(!["calibration","seed","catalogue"].includes(mode)||!/^[1-9][0-9]{0,8}$/.test(round??"")||!out)
  throw new Error("usage: autonomous-build.ts calibration|seed|catalogue ROUND OUT [SEED_ROLE]");
await mkdir(out,{mode:0o700});
const save=(name:string,value:string)=>writeFile(join(out,name),value,{flag:"wx"});
const writer=await localAuthor(LOCAL_MODELS.writer,Number(round)),tester=await localAuthor(LOCAL_MODELS.tester,Number(round));
const summary:Record<string,unknown>={mode,round:Number(round)};
// The checked-in index is verified against the Markdown before any context reaches a model.
const knowledge=loadKnowledge();
let assignmentForKnowledge: {role:string;taskKind:string;purpose:string}|undefined;
let contract:BuildContract|null=null;
if(mode==="calibration")contract=calibration();
else if(mode==="seed"){contract=seedContracts().find(c=>c.role===role)??null;if(!contract)throw new Error("unknown seed role");}
else{
  const open=autonomousAssignments(),assignment=open.find(a=>a.role===role)??open[(Number(round)-1)%open.length];
  assignmentForKnowledge=assignment;
  const context=taskKnowledge(knowledge,assignment,"contract");
  summary.contractKnowledge=context;
  Object.assign(summary,{role:assignment.role,openRoles:open.length});
  const drafter=await localAuthor(LOCAL_MODELS.drafter,Number(round));
  summary.drafter={name:drafter.name,digest:drafter.digest};
  try{const drafted=await draftContractInSteps(assignment,knowledgeAware(drafter.ask,context,true));contract=drafted.contract;summary.contractAttempts=drafted.attempts;}
  catch(e){if(!(e instanceof BuildContractError))throw e;Object.assign(summary,{outcome:"refused",reason:"contract:"+e.issue});}
}
if(contract){
  await save("contract.json",JSON.stringify(contract,null,2)+"\n");
  const context=taskKnowledge(knowledge,assignmentForKnowledge??{role:contract.role,taskKind:contract.taskKind,purpose:contract.purpose},"build");
  // Recorded, not given to the writer: in a measurement an unrelated note broke a build that otherwise passes (proposal 0004).
  summary.buildKnowledge={...context,givenToWriter:false};
  const {record,source,cases}=await buildCandidate({contract,writer,tester});
  await save("build.json",JSON.stringify(record,null,2)+"\n");
  if(cases)await save("cases.json",canonical(cases)+"\n");
  if(source)await save("worker.js",source);
  // Generated text may look like a workflow command, so command handling is off while it is printed.
  const quiet=randomUUID();
  console.log("::group::Contract and code\n::stop-commands::"+quiet+"\n"+JSON.stringify(contract)+"\n"+(source??"no code")+"\n::"+quiet+"::\n::endgroup::");
  Object.assign(summary,{role:record.role,outcome:record.outcome,reason:record.reason,caseAttempts:record.caseAttempts,codeAttempts:record.codeAttempts});
}
summary.models=[writer,tester].map(({name,digest})=>({name,digest}));
await save("summary.json",JSON.stringify(summary,null,2)+"\n");
console.log(JSON.stringify(summary));
