/**
 * Run an unknown worker as a black box.
 *
 * The container holds only the candidate and a small runner. It receives inputs and returns answers.
 * Expected answers stay in this process, so code that patches assertions, prints a fake test report
 * or exits early can only produce a wrong or missing answer. Comparison happens here, never beside
 * the candidate.
 */
import {randomUUID} from "node:crypto";
import {spawn,spawnSync} from "node:child_process";
import {chmodSync,mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {localDockerEnvironment} from "./docker-local-transport.ts";
import {harnessInterference} from "./test-integrity.ts";
import {canonical,shapeProblem,type BuildContract} from "./build-contract.ts";

export type Observation={kind:"value";value:unknown}|{kind:"refused"}|{kind:"crashed"};
export type RunResult=
  | {status:"ran";observations:Observation[]}
  /** The candidate did not give one well-formed answer per input. */
  | {status:"failed";reason:"load"|"timeout"|"no-answer"|"malformed"|"too-much-output"|"exit"}
  /** Docker itself was not usable. This says nothing about the candidate. */
  | {status:"unavailable";reason:string};
export type RunCandidate=(source:string,inputs:unknown[])=>Promise<RunResult>;

const FORBIDDEN:[RegExp,string][]=[
  [/\bimport\b|\brequire\b/,"imports"],
  [/\bfetch\b|\bWebSocket\b|\bXMLHttpRequest\b|\bEventSource\b|\bnavigator\b/,"network"],
  [/\bDate\b|\bperformance\b|\bcrypto\b|\bMath\s*\.\s*random\b|\bMath\s*\[|\bIntl\b|\btoLocale/,"unstable-result"],
  [/\basync\b|\bawait\b|\bPromise\b|\bset(?:Timeout|Interval|Immediate)\b|\bqueueMicrotask\b|\bfunction\s*\*|\byield\b/,"asynchronous"],
  [/\bProxy\b|\bReflect\b|\bSymbol\b|\bprototype\b|__proto__|\bsetPrototypeOf\b|\bdefinePropert|\bthis\b|\bwith\s*\(|\bdebugger\b/,"language-internals"],
  [/\bWebAssembly\b|\bSharedArrayBuffer\b|\bAtomics\b|\bBuffer\b|\bconsole\b|\bself\b|\bwindow\b/,"host-object"],
  [/^(?:let|var)\b/m,"module-state"],
];
export const MAX_SOURCE=16384;
/** Early, readable refusal. The isolation above does not depend on this list being complete. */
export function sourceProblem(source:unknown):string|null{
  if(typeof source!=="string"||!source.trim())return "empty";
  if(Buffer.byteLength(source)>MAX_SOURCE)return "too-long";
  if(source.includes("\0"))return "not-text";
  for(const [pattern,why] of FORBIDDEN)if(pattern.test(source))return why;
  if(harnessInterference(source))return "host-object";
  const exported=source.match(/\bexport\b/g)??[];
  if(exported.length!==1||!/^export function run\s*\(\s*input\s*\)\s*\{/m.test(source))return "one-export-run-input";
  return null;
}

export const RUNNER=`import {readFileSync,writeSync} from "node:fs";
const parse=JSON.parse,text=JSON.stringify,write=writeSync;
const {inputs}=parse(readFileSync(0,"utf8"));
let run;
try{({run}=await import("./worker.js"));if(typeof run!=="function")throw 0;}
catch{write(1,'{"load":"failed"}\\n');process.exit(0);}
for(const input of inputs){
  let line;
  try{const value=run(input);line=text({value});if(value===undefined||line===undefined)line='{"crashed":true}';}
  catch(e){line=e instanceof Error&&e.message==="invalid input"?'{"refused":true}':'{"crashed":true}';}
  write(1,line+"\\n");
}
`;
const MAX_OUTPUT=262144;

/** Parse the runner's lines. Anything other than exactly one answer per input is a failure. */
export function readObservations(output:string,count:number):RunResult{
  if(output==='{"load":"failed"}\n')return {status:"failed",reason:"load"};
  const lines=output.split("\n");
  if(lines.pop()!==""||lines.length!==count)return {status:"failed",reason:"no-answer"};
  const observations:Observation[]=[];
  for(const line of lines){
    let row:any;try{row=JSON.parse(line);}catch{return {status:"failed",reason:"malformed"};}
    const keys=row&&typeof row==="object"&&!Array.isArray(row)?Object.keys(row):[];
    if(keys.length!==1)return {status:"failed",reason:"malformed"};
    if(keys[0]==="value")observations.push({kind:"value",value:row.value});
    else if(keys[0]==="refused"&&row.refused===true)observations.push({kind:"refused"});
    else if(keys[0]==="crashed"&&row.crashed===true)observations.push({kind:"crashed"});
    else return {status:"failed",reason:"malformed"};
  }
  return {status:"ran",observations};
}

/** Real isolation: no network, no writable files, no host variables, no privileges, no code from text, bounded time. */
export const containerRunner=(timeoutMs=20000):RunCandidate=>async(source,inputs)=>{
  if(process.platform==="win32")return {status:"unavailable",reason:"windows-not-tested"};
  let env:ReturnType<typeof localDockerEnvironment>;
  try{env=localDockerEnvironment();}catch{return {status:"unavailable",reason:"no-local-docker-socket"};}
  const image=spawnSync("docker",["image","inspect","--format","{{.Id}}","node:22-alpine"],{encoding:"utf8",timeout:8000,maxBuffer:2000,env});
  const imageId=image.stdout?.trim()??"";
  if(image.status!==0||!/^sha256:[a-f0-9]{64}$/.test(imageId))return {status:"unavailable",reason:"no-local-image"};
  const stage=mkdtempSync(join(tmpdir(),"eaiwork-candidate-")),name="eaiwork-candidate-"+randomUUID();
  try{
    chmodSync(stage,0o755);
    for(const [file,content] of [["package.json",'{"type":"module"}\n'],["worker.js",source],["runner.js",RUNNER]])
      writeFileSync(join(stage,file),content,{mode:0o644,flag:"wx"});
    return await new Promise<RunResult>(done=>{
      const child=spawn("docker",["run","--rm","-i","--pull=never","--name",name,"--network=none","--read-only","--cap-drop=ALL",
        "--security-opt=no-new-privileges","--user=65534:65534","--pids-limit=64","--memory=256m","--memory-swap=256m","--cpus=1",
        "--mount","type=bind,src="+stage+",dst=/work,readonly","--workdir","/work",imageId,"node","--disallow-code-generation-from-strings","runner.js"],
        {stdio:["pipe","pipe","ignore"],shell:false,env});
      const chunks:Buffer[]=[];let size=0,settled=false;
      const finish=(result:RunResult)=>{if(settled)return;settled=true;clearTimeout(timer);child.kill("SIGKILL");done(result);};
      const timer=setTimeout(()=>finish({status:"failed",reason:"timeout"}),timeoutMs);
      child.on("error",()=>finish({status:"unavailable",reason:"docker-start"}));
      child.stdin.on("error",()=>{/* The candidate may exit without reading; its missing answers decide. */});
      child.stdout.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>MAX_OUTPUT)finish({status:"failed",reason:"too-much-output"});else chunks.push(chunk);});
      child.on("close",code=>{
        // 125 is Docker's own failure code; everything else comes from the container.
        if(code===125)finish({status:"unavailable",reason:"docker-run"});
        else if(code!==0)finish({status:"failed",reason:"exit"});
        else finish(readObservations(Buffer.concat(chunks).toString("utf8"),inputs.length));
      });
      child.stdin.end(JSON.stringify({inputs}));
    });
  }finally{
    spawnSync("docker",["rm","-f",name],{timeout:8000,stdio:"ignore",env});
    rmSync(stage,{recursive:true,force:true});
  }
};
export const runInContainer:RunCandidate=containerRunner();

export type Case={input:unknown;output:unknown}|{input:unknown;refused:true};
export type Verdict={
  status:"passed"|"failed"|"unavailable";
  /** Indexes of cases with a wrong answer. */
  wrong:number[];reason:string|null;observations:Observation[];
};
const right=(contract:BuildContract,c:Case,seen:Observation)=>"refused" in c?seen.kind==="refused":
  seen.kind==="value"&&shapeProblem(contract.output,seen.value)===null&&canonical(seen.value)===canonical(c.output);

/** Ask every question twice, in opposite order, in two fresh containers. Memory or chance then shows. */
export async function checkCandidate(contract:BuildContract,source:string,cases:readonly Case[],run:RunCandidate=runInContainer):Promise<Verdict>{
  const none=(status:"failed"|"unavailable",reason:string):Verdict=>({status,wrong:[],reason,observations:[]});
  if(!cases.length)return none("failed","no-cases");
  const problem=sourceProblem(source);if(problem)return none("failed","source:"+problem);
  const inputs=cases.map(c=>c.input);
  const first=await run(source,inputs);
  if(first.status!=="ran")return none(first.status,"run:"+first.reason);
  const wrong=cases.flatMap((c,i)=>right(contract,c,first.observations[i])?[]:[i]);
  if(wrong.length)return {status:"failed",wrong,reason:"wrong-answer",observations:first.observations};
  const second=await run(source,[...inputs].reverse());
  if(second.status!=="ran")return none(second.status,"run:"+second.reason);
  if(canonical([...second.observations].reverse())!==canonical(first.observations))
    return {status:"failed",wrong:[],reason:"unstable-answer",observations:first.observations};
  return {status:"passed",wrong:[],reason:null,observations:first.observations};
}
