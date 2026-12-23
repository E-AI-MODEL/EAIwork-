/**
 * Decide whether an unknown candidate may be admitted. No model takes part, and nothing a candidate
 * says about itself counts: contract, hashes and answers are all established again from the bytes.
 *
 * The gate proves that code does what its contract and cases say. It does not prove that the
 * contract is sensible or the worker useful. This module decides; it never merges.
 */
import {canonical,contractSha256,readBuildContract,sha256,BuildContractError,type BuildContract,type KnownContract} from "./build-contract.ts";
import {contractCases,parseCases} from "./autonomous-builder.ts";
import {checkCandidate,containerRunner,sourceProblem,type Case,type RunCandidate} from "./isolated-candidate.ts";
import {mutants} from "./mutants.ts";

export const GATE_FILES=["build.json","cases.json","contract.json","worker.js"] as const;
export const GATE_ROOT="generated/workers/";
/** Deliberate faults that change nothing observable exist, so a perfect score cannot be required. */
export const GATE_LIMITS=Object.freeze({dailyMax:3,minMutants:3,minKilled:0.8,maxFileBytes:65536});

export type Change={status:string;path:string};
export type Candidate={role:string;files:Record<string,string>;changes:Change[]};
export type Policy={
  /** The raw switch value. Only the exact text "true" turns admission on. */
  enabled:string|undefined;admittedToday:number;known?:readonly KnownContract[];
};
export type CheckId="paths"|"contract"|"source"|"cases"|"record"|"answers"|"faults";
export type GateVerdict={
  format:"eaiwork-gate-verdict-v1";role:string;
  /** Quality only: every check passed. */
  proven:boolean;
  decision:"admit"|"refuse"|"unavailable";reason:string;
  checks:{id:CheckId;ok:boolean;detail:string}[];
  faults:{tried:number;noticed:number}|null;
  subject:{contractSha256:string;casesSha256:string;sourceSha256:string}|null;
  merged:false;
};

function recordProblem(content:string,contract:BuildContract,cases:Case[],source:string):string|null{
  let r:any;try{r=JSON.parse(content);}catch{return "non-json";}
  const keys=["admitted","caseAttempts","casesSha256","codeAttempts","contractSha256","format","outcome","reason","requestedPermissions","role","sourceSha256","tester","writer"];
  if(!r||typeof r!=="object"||Array.isArray(r)||Object.keys(r).sort().join()!==keys.join())return "fields";
  if(r.format!=="eaiwork-autonomous-build-v1"||r.outcome!=="candidate-tested"||r.reason!==null)return "outcome";
  if(r.admitted!==false||!Array.isArray(r.requestedPermissions)||r.requestedPermissions.length)return "claims-authority";
  if(r.role!==contract.role)return "role";
  if(r.contractSha256!==contractSha256(contract))return "contract-hash";
  if(r.casesSha256!==sha256(canonical(cases)))return "cases-hash";
  if(r.sourceSha256!==sha256(source))return "source-hash";
  for(const who of [r.writer,r.tester])if(!who||typeof who.name!=="string"||!/^[a-f0-9]{64}$/.test(who.digest))return "model-identity";
  return r.writer.digest===r.tester.digest?"writer-is-tester":null;
}

export async function judgeCandidate(candidate:Candidate,policy:Policy,run:RunCandidate=containerRunner(),runFault:RunCandidate=containerRunner(5000)):Promise<GateVerdict>{
  const {role,files,changes}=candidate;
  const verdict:GateVerdict={format:"eaiwork-gate-verdict-v1",role:/^[a-z0-9-]{1,60}$/.test(role)?role:"invalid",proven:false,decision:"refuse",reason:"",checks:[],faults:null,subject:null,merged:false};
  const pass=(id:CheckId,detail="ok")=>{verdict.checks.push({id,ok:true,detail});};
  const stop=(id:CheckId,detail:string,decision:"refuse"|"unavailable"="refuse")=>{verdict.checks.push({id,ok:false,detail});verdict.decision=decision;verdict.reason=id+":"+detail;return verdict;};

  // 1. Only four new files in this worker's own folder. Workflows, the gate and existing workers stay out of reach.
  const allowed=GATE_FILES.map(f=>GATE_ROOT+role+"/"+f);
  if(verdict.role!==role)return stop("paths","role");
  if(Object.keys(files).sort().join()!==GATE_FILES.join())return stop("paths","files");
  if(changes.some(c=>c.status!=="A"||!allowed.includes(c.path))||new Set(changes.map(c=>c.path)).size!==allowed.length||changes.length!==allowed.length)return stop("paths","changes");
  if(Object.values(files).some(f=>typeof f!=="string"||Buffer.byteLength(f)>GATE_LIMITS.maxFileBytes))return stop("paths","size");
  pass("paths");

  // 2. The contract is parsed again and compared with everything already admitted.
  let contract:BuildContract;
  try{contract=readBuildContract(files["contract.json"],policy.known);}
  catch(e){if(!(e instanceof BuildContractError))throw e;return stop("contract",e.issue);}
  if(contract.role!==role)return stop("contract","role");
  pass("contract");

  // 3. Early refusal of code that reaches beyond its input. Isolation does not depend on it.
  const source=files["worker.js"],problem=sourceProblem(source);
  if(problem)return stop("source",problem);
  pass("source");

  // 4. The tester's cases must be complete and must not repeat what the writer was shown.
  let cases:Case[];
  try{cases=parseCases(JSON.stringify({cases:JSON.parse(files["cases.json"])}),contract);}
  catch(e){return stop("cases",(e as {issue?:string}).issue??"non-json");}
  pass("cases",String(cases.length));

  // 5. The build record must describe exactly these bytes.
  const wrongRecord=recordProblem(files["build.json"],contract,cases,source);
  if(wrongRecord)return stop("record",wrongRecord);
  verdict.subject={contractSha256:contractSha256(contract),casesSha256:sha256(canonical(cases)),sourceSha256:sha256(source)};
  pass("record");

  // 6. All answers again, twice and in opposite order.
  const all=[...contractCases(contract),...cases];
  const answers=await checkCandidate(contract,source,all,run);
  if(answers.status!=="passed")return stop("answers",answers.reason!+(answers.wrong.length?":"+answers.wrong.length+"-of-"+all.length:""),answers.status==="unavailable"?"unavailable":"refuse");
  pass("answers",String(all.length));

  // 7. Break the code on purpose. The cases must notice.
  let tried=0,noticed=0;
  for(const fault of mutants(source)){
    const result=await runFault(fault,all.map(c=>c.input));
    if(result.status==="unavailable")return stop("faults",result.reason,"unavailable");
    // Code that no longer loads shows nothing about the cases.
    if(result.status==="failed"&&result.reason==="load")continue;
    tried++;
    if(result.status==="failed"||canonical(result.observations)!==canonical(answers.observations))noticed++;
  }
  verdict.faults={tried,noticed};
  if(tried<GATE_LIMITS.minMutants)return stop("faults","too-few:"+tried);
  if(noticed/tried<GATE_LIMITS.minKilled)return stop("faults","unnoticed:"+(tried-noticed)+"-of-"+tried);
  pass("faults",noticed+"-of-"+tried);
  verdict.proven=true;

  // Policy comes last, so a trial run still shows the quality verdict while the switch is off.
  if(policy.enabled!=="true")verdict.reason="policy:switched-off";
  else if(!Number.isSafeInteger(policy.admittedToday)||policy.admittedToday<0||policy.admittedToday>=GATE_LIMITS.dailyMax)verdict.reason="policy:daily-maximum";
  else{verdict.decision="admit";verdict.reason="all-checks-passed";}
  return verdict;
}
