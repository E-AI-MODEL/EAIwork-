import {test} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

const script=join(import.meta.dirname,"../scripts/autonomy-next.sh"),workflow=readFileSync(join(import.meta.dirname,"../.github/workflows/autonomous-builder.yml"),"utf8");
function next(t:any,runs:object[],env:object={}){
  const d=mkdtempSync(join(tmpdir(),"next-"));t.after(()=>rmSync(d,{recursive:true,force:true}));mkdirSync(join(d,"bin"));
  writeFileSync(join(d,"runs"),JSON.stringify({workflow_runs:[{id:7,status:"in_progress",event:"schedule"},...runs]}));
  writeFileSync(join(d,"bin/gh"),'#!/bin/sh\ncase "$*" in *dispatches*) echo "$*" >> "'+d+'/started";; *) [ -z "$BROKEN" ] || exit 1; cat "'+d+'/runs";; esac\n',{mode:0o755});
  let out="";try{out=execFileSync("bash",[script],{encoding:"utf8",stdio:["ignore","pipe","pipe"],env:{PATH:join(d,"bin")+":"+process.env.PATH,AUTONOMY_ENABLED:"true",GITHUB_REPOSITORY:"o/r",GITHUB_REF_NAME:"main",GITHUB_RUN_ID:"7",ROUND_STARTED:"0",...env} as any});}catch{out="failed";}
  return {out,started:existsSync(join(d,"started"))?readFileSync(join(d,"started"),"utf8").trim().split("\n"):[]};
}
test("a finished round starts exactly one next round on its own branch",t=>{
  const r=next(t,[{id:6,status:"completed",event:"schedule"},{id:8,status:"in_progress",event:"pull_request"}]);
  assert.equal(r.started.length,1);assert.match(r.started[0],/ref=main$/);
});
test("no second chain, no start with the switch off and none without a readable list of runs",t=>{
  for(const event of ["schedule","workflow_dispatch"])assert.deepEqual(next(t,[{id:8,status:"queued",event}]).started,[]);
  for(const AUTONOMY_ENABLED of ["","false","TRUE"])assert.deepEqual(next(t,[],{AUTONOMY_ENABLED}).started,[]);
  const r=next(t,[],{BROKEN:"1"});assert.equal(r.out,"failed");assert.deepEqual(r.started,[]);
});
test("it waits for the full interval",t=>{
  const from=Date.now(),r=next(t,[],{ROUND_STARTED:String(Math.floor(from/1000)),ROUND_EVERY:"3",ROUND_POLL:"1"});
  assert.equal(r.started.length,1);assert.ok(Date.now()-from>=2000);
});
test("only the last job may start workflows, and it may do nothing else",()=>{
  assert.equal((workflow.match(/actions: write/g)??[]).length,1);
  const job=workflow.slice(workflow.indexOf("\n  next:\n"));
  assert.match(job,/permissions:\n      contents: read\n      actions: write\n/);assert.match(job,/github\.ref == 'refs\/heads\/main'/);assert.doesNotMatch(job,/download-artifact|contents: write/);
});
