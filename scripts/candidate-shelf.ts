import {readFile,readdir,writeFile} from "node:fs/promises";
import {join} from "node:path";
const md=(v:string)=>v.replace(/[|[\]<>]/g," ");
type Row={id:string;version:string;phase:string;task:string;path:string};
const allowed=/^[a-z][a-z0-9-]{2,62}$/;
const versionPattern=/^\d+\.\d+\.\d+$/;
function row(id:string,version:string,phase:string,task:string,path:string):Row{
  if(![id,phase,task].every(x=>typeof x==="string"&&allowed.test(x))||!versionPattern.test(version))
    throw new Error("invalid worker shelf label");
  return {id,version,phase,task,path};
}
export async function writeCandidateShelf(root:string,result:{cohort:number;checked:number;admitted:number}){
  if(result.checked!==100||result.admitted!==0)throw new Error("worker shelf requires independent batch review");
  const index=JSON.parse(await readFile(join(root,"packages","index.json"),"utf8"));
  if(index.cohort!==result.cohort||index.candidates.length!==result.checked)throw new Error("invalid batch index");
  const roles:Row[]=index.candidates.map((x:Row)=>row(x.id,x.version,x.phase,x.task,"packages/"+x.id));
  const supervisors:Row[]=[];
  if(result.cohort===0){
    for(const id of (await readdir(join(root,"control"))).sort()){
      if(!allowed.test(id))throw new Error("invalid control directory");
      const c=JSON.parse(await readFile(join(root,"control",id,"contract.json"),"utf8"));
      supervisors.push(row(id,c.version,id==="candidate-mission-planner"?"plannen":id==="candidate-phase-dispatcher"?"uitvoeren":"controleren",id,"control/"+id));
    }
    for(const id of (await readdir(join(root,"catalogue"))).filter(x=>!x.endsWith(".json")).sort()){
      if(!allowed.test(id))throw new Error("invalid catalogue directory");
      const c=JSON.parse(await readFile(join(root,"catalogue",id,"contract.json"),"utf8"));
      const phase=c.taskKinds[0]==="dependency-map"?"plannen":c.taskKinds[0]==="stats-analyze"?"analyseren":
        c.taskKinds[0]==="delivery-check"?"controleren":"zoeken";
      roles.push(row(id,c.version,phase,c.taskKinds[0],"catalogue/"+id));
    }
  }
  const by=(a:Row,b:Row)=>a.phase.localeCompare(b.phase)||a.task.localeCompare(b.task)||a.id.localeCompare(b.id);
  const title="# Verified worker shelf: cohort "+(result.cohort+1);
  const lead="Candidate packages, not released workers. Certificates bind the exact code, contract, version and Builder fixture results.";
  const lines=[title,"",lead,"","## Supervisors","",
    ...(supervisors.length?supervisors.sort(by).map(x=>"- ["+x.id+"]("+x.path+"/contract.json) "+x.version):["No additional supervisors in this cohort."]),"",
    "## Workers by phase and task","","| Phase | Task | Worker | Version | Code | Contract | Certificate |","| --- | --- | --- | --- | --- | --- | --- |",
    ...roles.sort(by).map(x=>"| "+[x.phase,x.task,x.id,x.version,"[TS]("+x.path+"/worker.ts)","[JSON]("+x.path+"/contract.json)","[Proof]("+x.path+"/certificate.json)"].map(mdLinkSafe).join(" | ")+" |")];
  await writeFile(join(root,"README.md"),lines.join("\n")+"\n",{flag:"wx",mode:0o600});
  await writeFile(join(root,"worker-shelf.json"),JSON.stringify({cohort:result.cohort,admitted:0,supervisors,workers:roles},null,2)+"\n",{flag:"wx",mode:0o600});
  return "Verified shelf: "+roles.length+" worker candidates and "+supervisors.length+" supervisors. See the verified-worker-shelf artifact for the role/phase/version index and certificates.";
}
function mdLinkSafe(s:string){return s.startsWith("[")?s:md(s);}
