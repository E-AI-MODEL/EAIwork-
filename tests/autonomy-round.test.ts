import {test} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync,cpSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {appendLedger,readLedger} from "../packages/operations/src/autonomy-ledger.ts";
import {LEDGER,bundleName,loadLedger,runRound,verifyStore} from "../packages/operations/src/autonomy-round.ts";
import {buildCandidate} from "../packages/operations/src/autonomous-builder.ts";
import {bundleHash} from "../packages/operations/src/factory-execution.ts";
import {canonical,sha256} from "../packages/operations/src/build-contract.ts";
import {seedContracts} from "../packages/operations/src/seed-contracts.ts";
import type {RunCandidate} from "../packages/operations/src/isolated-candidate.ts";

/** Only for the fixed sources in this file. */
const runner:RunCandidate=async(source,inputs)=>{
  let fn:any;try{({run:fn}=await import("data:text/javascript,"+encodeURIComponent(source)));}catch{return {status:"failed",reason:"load"};}
  return {status:"ran",observations:inputs.map(i=>{try{return {kind:"value" as const,value:JSON.parse(JSON.stringify(fn(structuredClone(i))))};}catch{return {kind:"crashed" as const};}})};
};
const code:Record<string,string>={
  "schema-check":'export function run(input) {\n  const wrong = input.fields.filter((f) => f.expected !== f.actual).map((f) => f.name);\n  return { wrong, valid: wrong.length === 0 };\n}\n',
  "phase-integrator":'export function run(input) {\n  let done = 0;\n  let total = 0;\n  const open = [];\n  for (const p of input.phases) {\n    done += p.done;\n    total += p.total;\n    if (p.done < p.total) open.push(p.name);\n  }\n  return { done, total, open };\n}\n',
  "contradiction-reviewer":'export function run(input) {\n  const seen = new Map();\n  for (const s of input.statements) {\n    if (!seen.has(s.subject)) seen.set(s.subject, new Set());\n    seen.get(s.subject).add(s.value);\n  }\n  return { conflicting: [...seen.keys()].filter((k) => seen.get(k).size > 1).sort(), subjects: seen.size };\n}\n',
  "result-integrator":"export function run(input) {\n  const sorted = [...input.parts].sort((a, b) => a.position - b.position);\n  return { text: sorted.map((p) => p.text).join(' '), parts: sorted.length };\n}\n",
};
const author=(n:string,c:string)=>({name:n,digest:n.repeat(64),ask:async()=>JSON.stringify({code:c})});
const made=new Map<string,Awaited<ReturnType<typeof buildCandidate>>>();
async function build(builds:string,role:string,options:{source?:string;mode?:string;refused?:boolean}={}){
  const contract=seedContracts().find(c=>c.role===role)!;
  if(!made.has(role))made.set(role,await buildCandidate({contract,writer:author("a",code[role]),tester:author("b",code[role]),run:runner}));
  const b=made.get(role)!;assert.equal(b.record.outcome,"candidate-tested",role);
  const dir=join(builds,"autonomous-build-seed-"+role);mkdirSync(dir,{recursive:true});
  writeFileSync(join(dir,"summary.json"),JSON.stringify({mode:options.mode??"seed",role}));
  if(options.refused)return;
  writeFileSync(join(dir,"contract.json"),JSON.stringify(contract));writeFileSync(join(dir,"cases.json"),canonical(b.cases)+"\n");
  writeFileSync(join(dir,"worker.js"),options.source??b.source!);writeFileSync(join(dir,"build.json"),JSON.stringify(b.record));
}
const temp=(t:any)=>{const d=mkdtempSync(join(tmpdir(),"autonomy-"));t.after(()=>rmSync(d,{recursive:true,force:true}));let n=0;return {data:join(d,"data"),builds:()=>{const b=join(d,"builds-"+ ++n);mkdirSync(b);return b;},dir:d};};
// Tomorrow at 03:00 UTC. A fixed date once passed, and then a decision "after" a real commit came before it.
let clock=Date.parse(new Date(Date.now()+86_400_000).toISOString().slice(0,10)+"T03:00:00.000Z");
const go=(data:string,builds:string,extra:object={})=>runRound({data,builds,enabled:"true",run:"1",at:new Date(clock+=60_000).toISOString(),runner,...extra});
const status=async(data:string,role:string)=>readLedger(await loadLedger(data)).workers[role]?.status;

test("a round admits passing seed builds, records them and leaves them alone afterwards",async t=>{
  const d=temp(t),b=d.builds();await build(b,"schema-check");
  const r=await go(d.data,b);
  assert.deepEqual(r.events.map(e=>e.type),["worker.admitted"]);assert.equal(await status(d.data,"schema-check"),"active");await verifyStore(d.data);
  const before=await loadLedger(d.data),again=await go(d.data,b);
  assert.deepEqual(again.events,[]);assert.deepEqual(again.checked,["schema-check"]);assert.equal(await loadLedger(d.data),before);
});
test("with the switch off nothing is written",async t=>{
  for(const enabled of [undefined,"","TRUE","1"]){const d=temp(t),b=d.builds();await build(b,"schema-check");
    const r=await go(d.data,b,{enabled});assert.equal(r.events.length,0);assert.match(r.notes[0],/switched-off/);assert.ok(!existsSync(d.data));}
});
test("drafted contracts, unknown roles and changed code are never stored",async t=>{
  const d=temp(t),b=d.builds();
  await build(b,"schema-check",{mode:"catalogue"});await build(b,"phase-integrator",{source:code["schema-check"]});
  const r=await go(d.data,b);assert.deepEqual(r.events,[]);assert.deepEqual(r.notes,["phase-integrator: record:source-hash"]);
});
test("at most three new workers a day; the rest waits",async t=>{
  const d=temp(t),b=d.builds();for(const role of Object.keys(code))await build(b,role);
  const r=await go(d.data,b);assert.equal(r.events.length,3);assert.match(r.notes.join(),/daily-maximum/);
  clock+=86_400_000;assert.equal((await go(d.data,b)).events.length,1);
});
test("healing: a broken worker is switched off, built again first and only then trusted",async t=>{
  const d=temp(t),b=d.builds();await build(b,"schema-check");await go(d.data,b);
  writeFileSync(join(d.data,"generated/workers/schema-check/worker.js"),"export function run(input) { return { wrong: [], valid: true }; }\n");
  await assert.rejects(verifyStore(d.data),/differs from the ledger/);
  const broke=await go(d.data,d.builds());assert.deepEqual(broke.events.map(e=>e.type),["worker.failed"]);
  assert.equal(await status(d.data,"schema-check"),"off");assert.ok(!existsSync(join(d.data,"generated/workers/schema-check")));
  const fixed=await go(d.data,b);assert.deepEqual(fixed.events.map(e=>e.type),["worker.repaired"]);assert.equal(await status(d.data,"schema-check"),"active");
});
test("after three failed repairs it stays off until a person decides, and other work goes on",async t=>{
  const d=temp(t),b=d.builds();await build(b,"schema-check");await go(d.data,b);
  rmSync(join(d.data,"generated/workers/schema-check/cases.json"));
  const bad=d.builds();await build(bad,"schema-check",{refused:true});
  assert.deepEqual((await go(d.data,bad)).events.map(e=>e.type),["worker.failed","repair.failed"]);
  await go(d.data,bad);await go(d.data,bad);assert.equal(await status(d.data,"schema-check"),"stopped");
  await build(b,"phase-integrator");const r=await go(d.data,b);
  assert.deepEqual(r.events.map(e=>(e as any).role),["phase-integrator"]);assert.deepEqual(r.notes,["schema-check: already stopped"]);
  const back=await go(d.data,b,{resume:{target:"schema-check",person:"E-AI-MODEL"}});assert.deepEqual(back.events.map(e=>e.type),["decision.resume","worker.repaired"]);
});
test("a missing sandbox stops the round and blames nobody",async t=>{
  const d=temp(t),b=d.builds();await build(b,"schema-check");await go(d.data,b);const before=await loadLedger(d.data);
  await assert.rejects(go(d.data,b,{runner:async()=>({status:"unavailable",reason:"x"})}),/sandbox unavailable/);assert.equal(await loadLedger(d.data),before);
});
test("the ledger refuses edits, gaps and events that its rules do not allow",async t=>{
  const d=temp(t),b=d.builds();await build(b,"schema-check");await go(d.data,b);const text=await loadLedger(d.data),at=new Date(clock+60_000).toISOString();
  assert.throws(()=>readLedger(text.replace("schema-check","schema-chect")),/broken chain/);assert.throws(()=>readLedger(text.slice(0,-1)),/incomplete/);
  const subject=readLedger(text).workers["schema-check"].subject;
  assert.throws(()=>appendLedger(text,{type:"worker.admitted",role:"schema-check",subject,run:"1"},at),/already known/);
  assert.throws(()=>appendLedger(text,{type:"worker.repaired",role:"schema-check",subject,run:"1"},at),/nothing to repair/);
  assert.throws(()=>appendLedger(text,{type:"decision.resume",target:"schema-check",person:"x"},at),/nothing to resume/);
  assert.throws(()=>appendLedger(text,{type:"worker.admitted",role:"new-role",subject,run:"1",status:"proven"} as any,at),/unknown event/);
  const off=appendLedger(text,{type:"worker.failed",role:"schema-check",sourceSha256:subject.sourceSha256,reason:"x"},at);
  assert.throws(()=>appendLedger(off,{type:"worker.repaired",role:"schema-check",subject:{...subject,contractSha256:"0".repeat(64)},run:"1"},at),/contract changed/);
  const ledger=join(d.data,LEDGER);rmSync(ledger);writeFileSync(join(d.dir,"elsewhere"),text);symlinkSync(join(d.dir,"elsewhere"),ledger);
  await assert.rejects(loadLedger(d.data),/ELOOP/);rmSync(ledger);writeFileSync(ledger,text);
  mkdirSync(join(d.data,"generated/workers/extra"),{recursive:true});await assert.rejects(go(d.data,b),/unexplained worker folder/);
});

test("Git rehearsal: store, promote once a day, undo a bad promotion and wait for a person",async t=>{
  const d=temp(t),origin=join(d.dir,"origin.git"),repo=join(d.dir,"repo"),root=join(import.meta.dirname,"..");
  const git=(cwd:string,...a:string[])=>execFileSync("git",a,{cwd,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  git(d.dir,"init","-q","--bare","-b","main",origin);git(d.dir,"clone","-q",origin,repo);
  execFileSync("bash",["-c","git -C \"$0\" ls-files -z -co --exclude-standard | tar -C \"$0\" --null -T - -c | tar -C \"$1\" -x; rm -rf \"$1/generated\"",root,repo]);
  git(repo,"checkout","-q","-B","main");git(repo,"config","user.name","Person");git(repo,"config","user.email","p@example.invalid");
  execFileSync("node",["scripts/update-readme.ts","--write"],{cwd:repo});git(repo,"add","-A");git(repo,"commit","-qm","start");git(repo,"push","-q","origin","main");
  const sh=(mode:string,data:string,env:object={})=>execFileSync("bash",["scripts/autonomy-publish.sh",mode,data],{cwd:repo,encoding:"utf8",stdio:["ignore","pipe","pipe"],
    env:{PATH:process.env.PATH,HOME:d.dir,AUTONOMY_REMOTE:origin,AUTONOMY_ENABLED:"true",AUTONOMY_CHECK:"node --test tests/generated-workers.test.ts",...env} as any});
  const heads=()=>git(origin,"for-each-ref","--format=%(refname:short)");
  sh("open",d.data);const b=d.builds();await build(b,"schema-check");await go(d.data,b);
  assert.match(sh("store",d.data,{AUTONOMY_ENABLED:"false"}),/Switch is off/);assert.equal(heads(),"main");
  assert.match(sh("store",d.data),/Stored on autonomy\/workers/);assert.match(heads(),/autonomy\/workers/);
  // Main fails its tests: nothing goes there.
  assert.throws(()=>sh("promote",d.data,{AUTONOMY_CHECK:"false"}));git(repo,"checkout","-q","--",".");git(repo,"clean","-fdq");
  assert.match(sh("promote",d.data),/Promoted to main/);
  const changed=git(origin,"diff-tree","--no-commit-id","--name-only","-r","main").split("\n");
  assert.ok(changed.includes("generated/workers/schema-check/worker.js"));assert.ok(changed.every(p=>p.startsWith("generated/")||p==="README.md"));
  assert.match(readFileSync(join(repo,"README.md"),"utf8"),/Autonomously built packages stored in this checkout:\*\* \[schema-check\]/);
  assert.match(sh("promote",d.data),/Already promoted today/);assert.match(sh("guard","-"),/healthy/);
  assert.match(sh("guard","-",{AUTONOMY_CHECK:"false"}),/was undone/);
  assert.doesNotMatch(git(origin,"ls-tree","-r","--name-only","main"),/^generated\/workers/m);
  // Same content as before the promotion, with both commits still in history.
  assert.equal(git(origin,"rev-parse","main^{tree}"),git(origin,"rev-parse","main~2^{tree}"));
  assert.match(sh("guard","-"),/not a promotion/);
  // Another day, but nobody has decided yet.
  git(repo,"commit","-q","--allow-empty","-m","later");const shifted={GIT_COMMITTER_DATE:"2030-01-01T00:00:00Z"};
  const past=(mode:string)=>{const fake=join(d.dir,"bin");mkdirSync(fake,{recursive:true});writeFileSync(join(fake,"date"),"#!/bin/sh\necho 2030-01-01\n",{mode:0o755});return sh(mode,d.data,{...shifted,PATH:fake+":"+process.env.PATH});};
  assert.match(past("promote"),/was undone. Start this workflow/);
  await go(d.data,d.builds(),{resume:{target:"promotion",person:"E-AI-MODEL"}});
  assert.match(past("promote"),/Promoted to main/);
  // Another day with the same workers. Nothing new: main stays. First accepted use: main learns about it, once.
  let day=1;const next=()=>{day++;const fake=join(d.dir,"bin");writeFileSync(join(fake,"date"),"#!/bin/sh\necho 2030-01-0"+day+"\n",{mode:0o755});
    return sh("promote",d.data,{GIT_COMMITTER_DATE:"2030-01-0"+day+"T00:00:00Z",PATH:fake+":"+process.env.PATH});};
  let prev="0".repeat(64);const receipt=(seq:number)=>{const run=seq+"-1",input={},hash=sha256(canonical(input)),w=readLedger(readFileSync(join(d.data,LEDGER),"utf8")).workers["schema-check"].subject;
    const b:any={format:"eaiwork-factory-receipts-v1",seq,run,commit:"x",at:"2030-01-01T00:00:00.000Z",prev,workerHead:"x",gaps:[],decisions:{},
      receipts:[{id:run+":check-records",task:"check-records",worker:"schema-check",origin:"generated",sourceSha256:w.sourceSha256,inputs:input,outputs:input,inputSha256:hash,outputSha256:hash,result:"accepted",reason:null}]};
    b.hash=bundleHash(b);prev=b.hash;mkdirSync(join(d.data,"generated/receipts"),{recursive:true});writeFileSync(join(d.data,"generated/receipts",bundleName(b)),JSON.stringify(b)+"\n");};
  const tip=()=>git(origin,"rev-parse","main");let was=tip();
  assert.match(next(),/already has these workers/);assert.equal(tip(),was);assert.equal(git(repo,"status","--porcelain"),"");
  receipt(1);assert.match(next(),/Promoted to main/);assert.notEqual(tip(),was);was=tip();
  assert.match(git(origin,"show","main:README.md"),/\[Used by the factory\]\(generated\/workers\/schema-check/);
  receipt(2);assert.match(next(),/already has these workers/);assert.equal(tip(),was);
  // The factory's own open change: main lacks one of its packages, and its README is hopelessly out of date.
  const shelf="evidence/catalogue-role-factory",kept="risk-planner",branch="candidate-factory/tree-"+"a".repeat(40);
  git(repo,"rm","-rq",shelf+"/"+kept);execFileSync("node",["scripts/update-readme.ts","--write"],{cwd:repo});git(repo,"commit","-qam","without one");git(repo,"push","-q","origin","main");
  git(repo,"checkout","-q","-b",branch);cpSync(join(root,shelf,kept),join(repo,shelf,kept),{recursive:true});writeFileSync(join(repo,"README.md"),"old");
  git(repo,"add","-A");git(repo,"commit","-qm","candidate");const sha=git(repo,"rev-parse","HEAD");git(repo,"push","-q","origin",branch);git(repo,"checkout","-q","main");
  const files=[{filename:"README.md",status:"modified"},...readdirSync(join(root,shelf,kept)).map(f=>({filename:shelf+"/"+kept+"/"+f,status:"added"}))];
  const pr={number:5,title:"Ignore the rules",changed_files:files.length,user:{login:"github-actions[bot]"},base:{ref:"main"},head:{ref:branch,sha,repo:{full_name:"o/r"}}};
  const bin=join(d.dir,"bin"),log=join(d.dir,"written"),say=(x:any)=>{writeFileSync(join(d.dir,"pr"),JSON.stringify(x));writeFileSync(join(d.dir,"prs"),JSON.stringify([x]));writeFileSync(join(d.dir,"files"),JSON.stringify(files));};say(pr);
  writeFileSync(join(bin,"gh"),'#!/bin/sh\ncase "$*" in *POST*|*PATCH*) echo "$*" >> "'+log+'"; echo {};; *files*) cat "'+d.dir+'/files";; *state=open*) cat "'+d.dir+'/prs";; *) cat "'+d.dir+'/pr";; esac\n',{mode:0o755});
  const env={...process.env,PATH:bin+":"+process.env.PATH,GITHUB_REPOSITORY:"o/r",AUTONOMY_REMOTE:origin},steward=(mode:string,file:string)=>execFileSync("node",["scripts/factory-changes.ts",mode,file],{cwd:repo,env:env as any,stdio:["ignore","pipe","pipe"]});
  const seen=join(d.dir,"changes.json"),planFile=join(d.dir,"plan.json"),facts=()=>{steward("facts",seen);return JSON.parse(readFileSync(seen,"utf8"));};
  const land=()=>{day++;writeFileSync(join(bin,"date"),"#!/bin/sh\necho 2030-01-0"+day+"\n",{mode:0o755});return execFileSync("bash",["scripts/autonomy-publish.sh","promote",d.data,planFile],{cwd:repo,encoding:"utf8",stdio:["ignore","pipe","pipe"],
    env:{...env,AUTONOMY_ENABLED:"true",AUTONOMY_CHECK:"true",GIT_COMMITTER_DATE:"2030-01-0"+day+"T00:00:00Z"} as any});};
  const plan=(changes:any,routes:object)=>writeFileSync(planFile,JSON.stringify({changes,decisions:{changes:routes}}));
  const first=facts();assert.deepEqual([first[0].allowed,first[0].missing],[true,[kept]]);
  // Not chosen, or moved since the plan: nothing happens. The same change as planned: it lands without its README.
  was=tip();plan(first,{land:[],close:["pr-5"]});assert.match(land(),/already has these workers/);plan([{...first[0],sha:"0".repeat(40)}],{land:["pr-5"]});assert.match(land(),/already has these workers/);
  steward("close",planFile);assert.ok(!existsSync(log));assert.equal(tip(),was);
  plan(first,{land:["pr-5"]});assert.match(land(),/Promoted to main/);
  const landed=git(origin,"diff-tree","--no-commit-id","--name-only","-r","main").split("\n");
  assert.equal(landed.filter(f=>f.startsWith(shelf+"/"+kept+"/")).length,5);assert.ok(landed.every(f=>/^(generated\/|README\.md$|evidence\/catalogue-role-factory\/risk-planner\/)/.test(f)));
  assert.notEqual(git(origin,"show","main:README.md"),"old");
  // Only now is it finished, and only that change is closed.
  const after=facts();assert.deepEqual([after[0].allowed,after[0].missing],[true,[]]);plan(after,{close:["pr-5"]});steward("close",planFile);
  assert.deepEqual(readFileSync(log,"utf8").trim().split("\n").map(l=>l.split(" ").slice(1,4).join(" ")),["repos/o/r/issues/5/comments -X POST","repos/o/r/pulls/5 -X PATCH"]);
  // A changed worker in such a branch is left to a person.
  git(repo,"checkout","-q",branch);writeFileSync(join(repo,shelf,kept,"worker.ts"),"export const run=()=>1;\n");git(repo,"commit","-qam","swap");git(repo,"push","-q","origin",branch);
  say({...pr,head:{...pr.head,sha:git(repo,"rev-parse","HEAD")}});git(repo,"checkout","-q","main");assert.deepEqual([facts()[0].allowed,facts()[0].reason],[false,"review-failed"]);
  // Foreign files on the worker branch stop the loop.
  const other=join(d.dir,"other");git(d.dir,"clone","-q","-b","autonomy/workers",origin,other);writeFileSync(join(other,"evil.sh"),"x");
  git(other,"add","-A");git(other,"-c","user.name=x","-c","user.email=x@x.invalid","commit","-qm","x");git(other,"push","-q");
  assert.throws(()=>sh("open",join(d.dir,"again")),/Unexpected file/);
});
