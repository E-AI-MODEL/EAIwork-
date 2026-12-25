/** Look at the last rounds on main and keep at most one open report. With WATCH_WRITE other than "true" it only prints. */
import {execFileSync} from "node:child_process";
import {appendFileSync} from "node:fs";
import {ALARM_TITLE,assess,failedTests,report,steps,type Failure} from "../packages/operations/src/factory-watch.ts";

const repo=process.env.GITHUB_REPOSITORY??"E-AI-MODEL/EAIwork-",write=process.env.WATCH_WRITE==="true",ownId=Number(process.env.WATCH_OWN_RUN||0);
const gh=(...args:string[])=>execFileSync("gh",["api",...args],{maxBuffer:64*1024*1024,stdio:["ignore","pipe","pipe"]}).toString();
const api=(path:string,...more:string[])=>JSON.parse(gh("repos/"+repo+"/"+path,...more));
// Newer versions of gh refuse a log with color codes without this option; older ones do not know the option.
const log=(id:number)=>{const path="repos/"+repo+"/actions/jobs/"+id+"/logs";try{return gh(path,"--allow-escape-sequences");}catch{return gh(path);}};
const say=(text:string)=>{console.log(text);if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,text+"\n");};
if(process.env.AUTONOMY_ENABLED!=="true"){say("Switch is off: silence is expected.");process.exit(0);}

const bad=["failure","timed_out","startup_failure"],jobsOf=(id:number):any[]=>api("actions/runs/"+id+"/jobs?per_page=100").jobs;
const rounds=api("actions/workflows/autonomous-builder.yml/runs?branch=main&per_page=50").workflow_runs.filter((r:any)=>["schedule","workflow_dispatch"].includes(r.event));
const health=assess(rounds,Date.now(),ownId?{id:ownId,failed:jobsOf(ownId).some(j=>bad.includes(j.conclusion))}:undefined);
const failures:Failure[]=health.state!=="failing"?[]:jobsOf(health.latest!).filter(j=>bad.includes(j.conclusion)).slice(0,10).map(j=>{
  // Build and gate logs may hold text written by a model, so those are named but not read.
  let tests:string[]=[];
  if(["sandbox","plan","check","round"].includes(j.name))try{tests=failedTests(log(j.id));}catch{say("The log of job "+j.id+" could not be read. The report names the job and step only.");}
  return {job:String(j.name).replace(/[^\w (),-]/g," ").slice(0,100),step:String(j.steps?.find((s:any)=>bad.includes(s.conclusion))?.name??"unknown").replace(/[`\n]/g," ").slice(0,100),tests};
});
const text=report(health,failures,repo);
const open=api("issues?state=open&creator=github-actions%5Bbot%5D&per_page=100").find((i:any)=>!i.pull_request&&i.title===ALARM_TITLE&&i.user?.login==="github-actions[bot]")??null;
const todo=steps(health,open,text);
say("Factory health: "+health.state+", failed in a row: "+health.streak+(todo.length?". Report: "+todo.map(s=>s.do).join(", "):"."));
for(const s of todo){
  if(!write){console.log("Would "+s.do+(s.text?":\n"+s.text:""));continue;}
  if(s.do==="open")api("issues","-X","POST","-f","title="+ALARM_TITLE,"-f","body="+s.text,"-f","assignees[]="+repo.split("/")[0]);
  else if(s.do==="comment")api("issues/"+open.number+"/comments","-X","POST","-f","body="+s.text);
  else api("issues/"+open.number,"-X","PATCH",...(s.do==="close"?["-f","state=closed"]:["-f","body="+s.text]));
}
