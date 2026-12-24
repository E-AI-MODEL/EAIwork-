/**
 * facts OUT | land PLAN | close PLAN
 * facts reads open pull requests as data. land copies reviewed packages into this checkout. close closes finished ones.
 * land and close establish the facts again and do only what both the plan and the new facts allow.
 */
import {execFileSync} from "node:child_process";
import {appendFileSync} from "node:fs";
import {cp,mkdir,mkdtemp,readFile,rm,writeFile,lstat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {ownPackages,PACKAGE_FILES,PACKAGE_ROOT,type Change} from "../packages/operations/src/factory-changes.ts";
import {reviewRole} from "./catalogue-role-factory.ts";

const [mode,file]=process.argv.slice(2),root=process.env.CHANGES_ROOT??fileURLToPath(new URL("..",import.meta.url));
if(!["facts","land","close"].includes(mode)||!file)throw new Error("usage: factory-changes.ts facts OUT | land PLAN | close PLAN");
const repo=process.env.GITHUB_REPOSITORY??"E-AI-MODEL/EAIwork-",remote=process.env.AUTONOMY_REMOTE??"https://github.com/"+repo+".git";
const run=(cmd:string,args:string[])=>execFileSync(cmd,args,{cwd:root,maxBuffer:32*1024*1024,stdio:["ignore","pipe","pipe"]});
const api=(path:string,...more:string[])=>JSON.parse(run("gh",["api","repos/"+repo+"/"+path,...more]).toString());
const say=(text:string)=>{console.error(text);if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,text+"\n");};
const exists=(p:string)=>lstat(p).then(()=>true,e=>{if(e.code==="ENOENT")return false;throw e;});

/** Packages of allowed changes are left in `work`, by change and role. */
async function facts(work:string):Promise<Change[]>{
  const open=api("pulls?state=open&base=main&sort=created&direction=asc&per_page=50"),out:Change[]=[];
  for(const listed of open){
    const pr=api("pulls/"+listed.number),change:Change={id:"pr-"+pr.number,number:pr.number,branch:String(pr.head?.ref),sha:String(pr.head?.sha),allowed:false,reason:null,roles:[],missing:[]};out.push(change);
    // More than 100 files is never a candidate change; the count then differs from the list.
    const own=ownPackages(pr,api("pulls/"+pr.number+"/files?per_page=100"),repo);
    if("reason" in own){change.reason=own.reason;continue;}
    try{
      run("git",["fetch","-q","--no-tags","--depth=1",remote,"refs/heads/"+change.branch]);
      if(run("git",["rev-parse","FETCH_HEAD"]).toString().trim()!==change.sha)throw new Error("moved");
      for(const role of own.roles){
        const dir=join(work,change.id,role),from=PACKAGE_ROOT+"/"+role;await mkdir(dir,{recursive:true});
        for(const line of run("git",["ls-tree",change.sha,from+"/"]).toString().trim().split("\n"))if(!line.startsWith("100644 blob "))throw new Error("file type");
        for(const f of PACKAGE_FILES)await writeFile(join(dir,f),run("git",["show",change.sha+":"+from+"/"+f]),{flag:"wx"});
        // Runs only this checkout's own reviewed recipe; the fetched source must equal it byte for byte.
        await reviewRole(dir,role);
        if(!await exists(join(root,from)))change.missing.push(role);
        else for(const f of PACKAGE_FILES)if(!(await readFile(join(dir,f))).equals(await readFile(join(root,from,f))))throw new Error("differs from main");
      }
      change.roles=own.roles;change.allowed=true;
    }catch(e){
      const why=(e as Error).message;change.missing=[];change.reason=["moved","file type","differs from main"].includes(why)?why.replaceAll(" ","-"):"review-failed";
    }
  }
  return out;
}
const work=await mkdtemp(join(tmpdir(),"changes-"));
try{
  const now=await facts(work);
  if(mode==="facts"){await writeFile(file,JSON.stringify(now));say("Open changes: "+(now.map(c=>c.id+(c.allowed?" missing "+c.missing.length:" "+c.reason)).join(", ")||"none"));}
  else{
    const plan=JSON.parse(await readFile(file,"utf8")),wanted=(kind:"land"|"close")=>{const ids:string[]=plan.decisions?.changes?.[kind]??[];
      return now.filter(c=>c.allowed&&ids.includes(c.id)&&plan.changes?.some((p:Change)=>p.id===c.id&&p.sha===c.sha)&&(c.missing.length>0)===(kind==="land"));};
    if(mode==="land")for(const c of wanted("land"))for(const role of c.missing){
      const to=join(root,PACKAGE_ROOT,role);if(await exists(to))continue;
      await cp(join(work,c.id,role),to,{recursive:true,errorOnExist:true,force:false});say("Took "+role+" from "+c.id+".");
    }
    else for(const c of wanted("close")){
      api("issues/"+c.number+"/comments","-X","POST","-f","body=Main now holds the same reviewed packages ("+c.roles.join(", ")+"), so this change is finished. Closed by the autonomous builder, proposal 0006.");
      api("pulls/"+c.number,"-X","PATCH","-f","state=closed");say("Closed "+c.id+".");
    }
  }
}finally{await rm(work,{recursive:true,force:true});}
