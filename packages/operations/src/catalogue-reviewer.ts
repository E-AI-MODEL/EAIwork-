/** Independent review. This worker receives no signing key and never imports uploaded code. */
import {deepStrictEqual,throws} from "node:assert/strict";
import {createHash,type KeyObject} from "node:crypto";
import {lstat,mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {legacyCatalogueRecipeIds,reviewedCatalogueMaterial} from "./catalogue-builder.ts";
import {verifyWorkerCertificate,workerCertificateSubject} from "./worker-certificate.ts";

export const cases:Record<string,{input:unknown;output:unknown;bad:unknown}>={
  "resource-planner":{input:{budget:3,tasks:[{id:"a",cost:4,priority:9},{id:"c",cost:2,priority:3},{id:"b",cost:2,priority:3},{id:"d",cost:1,priority:0}]},output:{selected:["b","d"],deferred:["a","c"],remaining:0},bad:{budget:1,tasks:[{id:"a",cost:1,priority:1},{id:"a",cost:1,priority:1}]}},
  "consistency-checker":{input:{records:[{key:"k",value:"z",source:"a"},{key:"k",value:"x",source:"a"},{key:"k",value:"z",source:"a"},{key:"j",value:"y",source:"b"}]},output:{conflicts:[{key:"k",values:["x","z"],sources:["a"]}]},bad:{records:[{key:"k",value:"x",source:"a",extra:true}]}},
  "risk-planner":{input:{actions:[{id:"send",effect:"external",approved:true},{id:"write",effect:"local",approved:true},{id:"erase",effect:"destructive",approved:true}]},output:{localCandidates:["write"],needsDecision:["send"],blocked:["erase"]},bad:{actions:[{id:"a",effect:"local",approved:"yes"}]}},
  "task-decomposer":{input:{roles:[{id:"z",dependsOn:["a","b"]},{id:"a",dependsOn:[]},{id:"b",dependsOn:[]}]},output:{tasks:[{id:"z:build",dependsOn:["a:review","b:review"]},{id:"z:review",dependsOn:["z:build"]},{id:"a:build",dependsOn:[]},{id:"a:review",dependsOn:["a:build"]},{id:"b:build",dependsOn:[]},{id:"b:review",dependsOn:["b:build"]}]},bad:{roles:[{id:"x",dependsOn:[]},{id:"x",dependsOn:[]}]}},
  "provenance-reporter":{input:{required:["p","q"],receipts:[{role:"q",sourceSha256:"1".repeat(64),inputSha256:"2".repeat(64),outputSha256:"3".repeat(64)}]},output:{complete:false,missing:["p"],recorded:["q"]},bad:{required:["p"],receipts:[{role:"q",sourceSha256:"1".repeat(64),inputSha256:"2".repeat(64),outputSha256:"3".repeat(64)}]}},
  "phase-planner":{input:{tasks:[{id:"z",dependsOn:["b","a"]},{id:"b",dependsOn:["a"]},{id:"i",dependsOn:[]},{id:"a",dependsOn:[]},{id:"c",dependsOn:["c"]}]},output:{phases:[["a","i"],["b"],["z"]],blocked:["c"]},bad:{tasks:[{id:"a",dependsOn:[]},{id:"a",dependsOn:[]}]}},
  "source-versioner":{input:{sourceId:"base",revision:"r:02"},output:{sourceId:"base",revision:"r:02",qualified:'["base","r:02"]'},bad:{sourceId:"base",revision:"r 02"}},
  "delivery-check":{input:{required:["d","b","a"],delivered:["a","x"]},output:{matches:false,missing:["d","b"],extra:["x"]},bad:{required:["a"],delivered:["a","a"]}},
  "dependency-mapper":{
    input:{tasks:[{id:"d",dependsOn:["b","a"]},{id:"b",dependsOn:[]},{id:"a",dependsOn:[]}]},
    output:{order:["a","b","d"],blocked:[]},
    bad:{tasks:[{id:"a",dependsOn:[]},{id:"a",dependsOn:[]}]},
  },
  "source-deduplicator":{
    input:{sourceIds:["registry:09","registry:9","registry:09"]},
    output:{unique:["registry:09","registry:9"],duplicates:["registry:09"]},
    bad:{sourceIds:["bad id"],changePolicy:true},
  },
  "statistics-analyzer":{
    input:{values:[0,0,3,-3]},output:{count:4,minimum:-3,maximum:3,mean:0},
    bad:{values:[1000000001]},
  },
};

async function checkedRead(dir:string,name:string){
  const p=join(dir,name),s=await lstat(p);
  if(!s.isFile()||s.size>65536)throw new Error("invalid stored candidate file: "+name);
  return readFile(p,"utf8");
}

export async function reviewCatalogueCheckpoint(root:string,issuer:string,publicKey:KeyObject){
  if(!(await lstat(root)).isDirectory())throw new Error("invalid checkpoint directory");
  const holds:unknown=JSON.parse(await checkedRead(root,"holds.json"));
  const ids=legacyCatalogueRecipeIds();
  if(!Array.isArray(holds)||!holds.every(id=>typeof id==="string"&&ids.includes(id))||holds.length!==new Set(holds).size)
    throw new Error("invalid catalogue holds");
  const queued:unknown=JSON.parse(await checkedRead(root,"queue.json"));
  if(!Array.isArray(queued)||queued.length>1||queued.some(id=>!["source-versioner","delivery-check"].includes(id)||holds.includes(id)))
    throw new Error("invalid catalogue queue");
  const temp=await mkdtemp(join(tmpdir(),"eai-independent-review-"));
  const rows:{role:string;status:"independently-checked"|"held"|"queued";checks:number}[]=[];
  try{
    for(const role of ids){
      const dir=join(root,role);
      if(holds.includes(role)||queued.includes(role)){
        const present=await lstat(dir).then(()=>true,(e:any)=>{if(e.code==="ENOENT")return false;throw e;});
        if(present)throw new Error("held or queued role contained an executable package");
        rows.push({role,status:holds.includes(role)?"held":"queued",checks:0});continue;
      }
      if(!(await lstat(dir)).isDirectory())throw new Error("invalid candidate directory");
      const trusted=reviewedCatalogueMaterial(role);
      const source=await checkedRead(dir,"worker.ts");
      if(source!==trusted.source)throw new Error("candidate differs from the reviewed recipe: "+role);
      const subject=workerCertificateSubject(trusted.contract,trusted.source,{
        suite:trusted.suite,sourceSha256:createHash("sha256").update(source).digest("hex"),
        passed:trusted.total,total:trusted.total,
      });
      const suppliedContract=JSON.parse(await checkedRead(dir,"contract.json"));
      deepStrictEqual(suppliedContract,trusted.contract,"candidate contract differs from the reviewed contract: "+role);
      const manifest=JSON.parse(await checkedRead(dir,"manifest.json"));
      if(manifest.role!==role||manifest.version!==trusted.contract.version||manifest.sourceSha256!==subject.sourceSha256||
         manifest.suite!==trusted.suite||manifest.tests?.passed!==trusted.total||manifest.tests?.total!==trusted.total||
         manifest.status!=="candidate-tested"||JSON.stringify(manifest.requestedPermissions)!=="[]")
        throw new Error("candidate test manifest differs from the reviewed recipe: "+role);
      if(!verifyWorkerCertificate(JSON.parse(await checkedRead(dir,"certificate.json")),subject,issuer,publicKey))
        throw new Error("independent review rejected candidate certificate: "+role);
      const local=join(temp,role+".ts");
      await writeFile(local,trusted.source,{flag:"wx",mode:0o600});
      const {run}=await import(pathToFileURL(local).href);
      const fixture=cases[role];
      if(!fixture)throw new Error("no independent fixture for role: "+role);
      deepStrictEqual(run(fixture.input),fixture.output);
      throws(()=>run(fixture.bad),/invalid catalogue input/);
      rows.push({role,status:"independently-checked",checks:2});
    }
    return {rows,scope:"technical-candidate-review",activations:0};
  }finally{await rm(temp,{recursive:true,force:true});}
}
