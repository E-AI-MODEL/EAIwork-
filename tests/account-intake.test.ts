import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {discoverAccountRepositories,reviewAccount,type AccountIntakeConfig} from "../packages/operations/src/account-intake.ts";
import {OpsStore} from "../packages/operations/src/store.ts";
import {builtinInventory} from "../packages/operations/src/execution.ts";

const config:AccountIntakeConfig={account:{login:"Owner",kind:"user",visibility:"public"},workflows:["ci.yml"]};
const row=(name:string,extra={})=>({full_name:"Owner/"+name,archived:false,disabled:false,private:false,...extra});

test("discovers all pages on the same origin and never sends a token in public mode",async()=>{
  let calls=0;
  const read=(async(url:string,init:RequestInit)=>{
    calls++;assert.match(url,/^https:\/\/api\.github\.com\/users\/Owner\/repos/);
    assert.equal(new Headers(init.headers).get("Authorization"),null);
    const page=new URL(url).searchParams.get("page");
    return Response.json(page==="1"?Array.from({length:100},(_,i)=>row("repo-"+i)):[row("-last"),row(".profile")]);
  }) as typeof fetch;
  const r=await discoverAccountRepositories(config,{read,token:"unused"});
  assert.equal(r.enumeration,"complete");assert.equal(r.scope,"public-only");
  assert.equal(r.repositories.length,102);assert.equal(calls,2);
});

test("authenticated personal enumeration refuses any other token identity",async()=>{
  let calls=0;
  const read=(async(url:string)=>{
    calls++;assert.equal(url,"https://api.github.com/user");
    return Response.json({login:"Unrelated"});
  }) as typeof fetch;
  const r=await discoverAccountRepositories({...config,account:{...config.account,visibility:"authenticated"}},{read,token:"fixture"});
  assert.equal(r.enumeration,"unavailable");assert.equal(calls,1);
});

test("distinguishes checked, archived, missing workflow, inaccessible workflow and denied source",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"eai-account-")),ops=new OpsStore(dir);
  const read=(async(url:string)=>{
    const u=new URL(url),p=u.pathname;
    if(p==="/users/Owner/repos")return Response.json([row("ci"),row("archive",{archived:true}),row("docs"),row("closed"),row("disabled",{disabled:true})]);
    if(p.endsWith("/actions/workflows")){
      if(p.includes("/closed/"))return new Response(null,{status:403});
      if(p.includes("/docs/"))return Response.json({total_count:0,workflows:[]});
      assert.ok(p.includes("/ci/"));return Response.json({total_count:1,workflows:[{path:".github/workflows/ci.yml",state:"active"}]});
    }
    if(p==="/repos/Owner/ci")return Response.json({full_name:"Owner/ci",default_branch:"main"});
    if(p==="/repos/Owner/ci/actions/workflows/ci.yml/runs")return Response.json({workflow_runs:[]});
    assert.fail(p);
  }) as typeof fetch;
  try{
    const result=await reviewAccount(ops,config,{read,inventory:builtinInventory()});
    const rows=Object.fromEntries(result.coverage.map(r=>[r.repository.split("/")[1],[r.state,r.workflowCheck]]));
    assert.deepEqual(rows,{archive:["archived",null],ci:["selected","no-run"],
      closed:["workflows-unavailable",null],disabled:["disabled",null],docs:["no-matching-workflow",null]});
    assert.equal(result.partial,true);
    const foreign=(async()=>Response.json([row("repo",{full_name:"Elsewhere/repo"})])) as typeof fetch;
    const rejected=await reviewAccount(ops,config,{read:foreign,inventory:builtinInventory()});
    assert.equal(rejected.enumeration,"unavailable");assert.equal(rejected.review,null);
  }finally{ops.close();rmSync(dir,{recursive:true,force:true})}
});
