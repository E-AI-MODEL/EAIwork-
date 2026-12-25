import {test} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {ALARM_TITLE,assess,failedTests,report,steps,type Round} from "../packages/operations/src/factory-watch.ts";

const now=Date.parse("2030-01-01T12:00:00Z"),ago=(h:number)=>new Date(now-h*3_600_000).toISOString();
/** Newest first: s success, f failure, c cancelled, r running. */
const rounds=(text:string):Round[]=>[...text].map((x,i)=>({id:100-i,created_at:ago(i+0.5),status:x==="r"?"in_progress":"completed",conclusion:({s:"success",f:"failure",c:"cancelled",r:null} as any)[x]}));
const state=(text:string,own?:any)=>{const h=assess(rounds(text),now,own);return [h.state,h.streak];};
test("three failures in a row raise the alarm; one success ends it",()=>{
  assert.deepEqual(state("sff"),["healthy",0]);assert.deepEqual(state("fs"),["waiting",1]);assert.deepEqual(state("ffs"),["waiting",2]);
  assert.deepEqual(state("fffs"),["failing",3]);assert.equal(assess(rounds("fffs"),now).since,ago(2.5));assert.deepEqual(state("ffff"),["failing",4]);
  // Cancelled and unfinished rounds neither count nor break the row.
  assert.deepEqual(state("rfcffs"),["failing",3]);assert.deepEqual(state("r"),["waiting",0]);
  // The round that reports about itself does count, before GitHub calls it finished.
  assert.deepEqual(state("rffs",{id:100,failed:true}),["failing",3]);assert.deepEqual(state("rfff",{id:100,failed:false}),["healthy",0]);
});
test("silence is noticed, whatever the last result was",()=>{
  const old=(text:string)=>rounds(text).map(r=>({...r,created_at:ago(5)}));
  assert.equal(assess(old("s"),now).state,"silent");assert.equal(assess([],now).state,"silent");assert.equal(assess(old("fff"),now).state,"silent");
});
test("one report: opened once, updated quietly, a new cause adds a message, recovery closes it",()=>{
  const h=assess(rounds("fffs"),now),more=assess(rounds("ffffs"),now),cause=(t:string)=>[{job:"sandbox",step:"x",tests:[t]}];
  const first=report(h,cause("a"),"o/r"),again=report(more,cause("a"),"o/r"),other=report(more,cause("b"),"o/r"),does=(...a:Parameters<typeof steps>)=>steps(...a).map(s=>s.do);
  assert.deepEqual(does(h,null,first),["open"]);assert.deepEqual(does(more,{body:first.body},again),["update"]);assert.deepEqual(does(more,{body:first.body},other),["update","comment"]);
  assert.deepEqual(does(assess(rounds("fs"),now),null,first),[]);assert.deepEqual(does(assess(rounds("s"),now),null,first),[]);assert.deepEqual(does(assess(rounds("s"),now),{body:first.body},first),["comment","close"]);
});
test("log text cannot mention people, add links or break out of the report",()=>{
  const log="2030-01-01T00:00:00Z not ok 3 - @someone ``` <img src=x> [a](http://b)\nnot ok 4 - plain name\nnot ok 4 - plain name\nok 5 - fine\n"+"not ok 9 - x\n".repeat(50);
  const names=failedTests(log);assert.deepEqual(names.slice(1),["plain name","x"]);assert.doesNotMatch(names[0],/[@`<>\[\]]/);
  const body=report(assess(rounds("fff"),now),[{job:"sandbox",step:"s",tests:names}],"o/r").body;assert.equal(body.match(/```/g)!.length,2);
  assert.ok(failedTests(Array.from({length:99},(_,i)=>"not ok 1 - t"+i).join("\n")).length===10);
});
function run(t:any,text:string,open:object[],env:object={}){
  const d=mkdtempSync(join(tmpdir(),"watch-"));t.after(()=>rmSync(d,{recursive:true,force:true}));mkdirSync(join(d,"bin"));
  const list=rounds(text).map(r=>({...r,event:"schedule",created_at:new Date(Date.now()-(100-r.id)*3_600_000).toISOString()}));
  const save=(n:string,x:any)=>writeFileSync(join(d,n),JSON.stringify(x));save("runs",{workflow_runs:[{...list[0],id:999,event:"pull_request",conclusion:"success"},...list]});save("issues",open);
  save("jobs",{jobs:[{id:1,name:"sandbox",conclusion:"failure",steps:[{name:"tests",conclusion:"failure"}]},{id:2,name:"build (x)",conclusion:"failure",steps:[]}]});
  writeFileSync(join(d,"bin/gh"),'#!/bin/sh\ncase "$*" in *POST*|*PATCH*) printf "%s\\n" "$2 $3 $4" >> "'+d+'/written"; echo {};; *jobs/1/logs*) case "$GH_KIND $*" in new*--allow*|old*logs) printf "\\033[36mstart\\033[0m\\nnot ok 1 - broken clock\\n";; *) exit 1;; esac;; *logs*) echo "read a model log" >> "'+d+'/written";; *jobs*) cat "'+d+'/jobs";; *issues*) cat "'+d+'/issues";; *) cat "'+d+'/runs";; esac\n',{mode:0o755});
  const out=execFileSync("node",[join(import.meta.dirname,"../scripts/factory-watch.ts")],{encoding:"utf8",stdio:["ignore","pipe","pipe"],env:{PATH:join(d,"bin")+":"+process.env.PATH,GH_KIND:"new",GITHUB_REPOSITORY:"o/r",AUTONOMY_ENABLED:"true",WATCH_WRITE:"true",...env} as any});
  return {out,written:existsSync(join(d,"written"))?readFileSync(join(d,"written"),"utf8").trim().split("\n"):[]};
}
const mine={number:7,title:ALARM_TITLE,user:{login:"github-actions[bot]"},body:"old"};
test("the script opens, updates and closes only its own report",t=>{
  assert.deepEqual(run(t,"fff",[{...mine,user:{login:"someone"}},{...mine,pull_request:{}},{...mine,title:"Other"}]).written,["repos/o/r/issues -X POST"]);
  assert.deepEqual(run(t,"fff",[mine]).written,["repos/o/r/issues/7 -X PATCH","repos/o/r/issues/7/comments -X POST"]);
  assert.deepEqual(run(t,"s",[mine]).written,["repos/o/r/issues/7/comments -X POST","repos/o/r/issues/7 -X PATCH"]);
  assert.deepEqual(run(t,"s",[]).written,[]);assert.deepEqual(run(t,"fff",[],{AUTONOMY_ENABLED:""}).written,[]);
  const dry=run(t,"fff",[],{WATCH_WRITE:""});assert.deepEqual(dry.written,[]);assert.match(dry.out,/failed test: broken clock/);
  // Both kinds of gh give the log. Without a readable log the report still goes out, and says less.
  assert.match(run(t,"fff",[],{WATCH_WRITE:"",GH_KIND:"old"}).out,/failed test: broken clock/);
  const blind=run(t,"fff",[],{GH_KIND:"none"});assert.match(blind.out,/could not be read/);assert.deepEqual(blind.written,["repos/o/r/issues -X POST"]);
});
test("the alarm can write issues and nothing else",()=>{
  const read=(f:string)=>readFileSync(new URL("../.github/workflows/"+f,import.meta.url),"utf8"),y=read("autonomous-builder.yml"),job=y.slice(y.indexOf("\n  alarm:\n"),y.indexOf("\n  close:\n"));
  for(const part of [job,read("factory-watch.yml")]){assert.deepEqual(part.match(/[a-z-]+: write/g),["issues: write"]);assert.match(part,/refs\/heads\/main/);}
  assert.match(job,/!cancelled\(\)/);
});
