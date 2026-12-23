import {validRepository,validWorkflow} from "./intake-record.ts";
import {reviewRepositories} from "./ci-triage.ts";
import type {OpsStore} from "./store.ts";
import type {RuntimeInventory} from "./selector.ts";

const API="https://api.github.com";
const MAX_PAGES=10;
const PAGE_SIZE=100;
const ownerPattern=/^[a-z0-9][a-z0-9-]{0,38}$/i;
export type AccountIntakeConfig={
  account:{login:string;kind:"user"|"organization";visibility:"public"|"authenticated"};
  workflows:string[];
};
type Reader={token?:string;read?:typeof fetch};
type Repository={repository:string;archived:boolean;disabled:boolean};
type Coverage={repository:string;state:"archived"|"disabled"|"no-matching-workflow"|"workflows-unavailable"|"deferred"|"selected";workflow?:string};

function validate(config:AccountIntakeConfig){
  if(!config||typeof config!=="object"||Object.keys(config).length!==2||
     !config.account||Object.keys(config.account).length!==3||
     typeof config.account.login!=="string"||!ownerPattern.test(config.account.login)||
     !["user","organization"].includes(config.account.kind)||
     !["public","authenticated"].includes(config.account.visibility)||
     !Array.isArray(config.workflows)||config.workflows.length<1||config.workflows.length>10||
     !config.workflows.every(validWorkflow)||new Set(config.workflows).size!==config.workflows.length)
    throw new Error("invalid account intake configuration");
}

function api(options:Reader,token?:string){
  const read=options.read??fetch;
  return async(path:string)=>{
    const response=await read(API+path,{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{
      Accept:"application/vnd.github+json","User-Agent":"EAIwork-account-intake",
      ...(token?{Authorization:"Bearer "+token}:{}),
    }});
    if(!response.ok)throw new Error("GitHub metadata unavailable");
    return response.json();
  };
}

/** Bounded enumeration on fixed GitHub endpoints. Never follows pagination links. */
export async function discoverAccountRepositories(config:AccountIntakeConfig,options:Reader={}){
  validate(config);
  const a=config.account;
  const token=a.visibility==="authenticated"?options.token:undefined;
  const scope=a.visibility==="public"?"public-only":"visible-to-configured-token";
  const get=api(options,token);
  const repositories=new Map<string,Repository>();
  const result=(enumeration:"complete"|"unavailable"|"page-limit")=>({
    account:a.login,scope,enumeration,repositories:[...repositories.values()].sort((x,y)=>x.repository.localeCompare(y.repository)),
  });
  const owner=a.login.toLowerCase();
  try{
    if(a.visibility==="authenticated"&&!token)return result("unavailable");
    if(a.kind==="user"&&a.visibility==="authenticated"){
      const identity=await get("/user");
      if(typeof identity?.login!=="string"||identity.login.toLowerCase()!==owner)return result("unavailable");
    }
    const route=a.kind==="organization"
      ?"/orgs/"+a.login+"/repos?type="+(token?"all":"public")
      :token?"/user/repos?affiliation=owner&visibility=all":"/users/"+a.login+"/repos?type=owner";
    for(let page=1;page<=MAX_PAGES;page++){
      const rows=await get(route+"&sort=full_name&direction=asc&per_page="+PAGE_SIZE+"&page="+page);
      if(!Array.isArray(rows)||rows.length>PAGE_SIZE)return result("unavailable");
      for(const row of rows){
        if(!row||!validRepository(row.full_name)||row.full_name.split("/")[0].toLowerCase()!==owner||
           typeof row.archived!=="boolean"||typeof row.disabled!=="boolean"||
           typeof row.private!=="boolean"||(!token&&row.private))return result("unavailable");
        const key=row.full_name.toLowerCase();
        if(repositories.has(key))return result("unavailable");
        repositories.set(key,{repository:row.full_name,archived:row.archived,disabled:row.disabled});
      }
      if(rows.length<PAGE_SIZE)return result("complete");
    }
    return result("page-limit");
  }catch{return result("unavailable")}
}

export async function reviewAccount(store:OpsStore,config:AccountIntakeConfig,options:Reader&{inventory:RuntimeInventory}){
  const discovered=await discoverAccountRepositories(config,options);
  const token=config.account.visibility==="authenticated"?options.token:undefined;
  const get=api(options,token);
  const coverage:Coverage[]=[];
  const selected:{repository:string;workflow:string}[]=[];
  // Hard budget per round. Repos not reached remain explicitly deferred.
  let checked=0;
  if(discovered.enumeration==="complete"){
    for(const repo of discovered.repositories){
      const {repository}=repo;
      if(repo.archived){coverage.push({repository,state:"archived"});continue}
      if(repo.disabled){coverage.push({repository,state:"disabled"});continue}
      if(checked>=200){coverage.push({repository,state:"deferred"});continue}
      checked++;
      try{
        const {workflows,total_count}=await get("/repos/"+repository+"/actions/workflows?per_page=100");
        if(!Array.isArray(workflows)||workflows.length!==total_count||workflows.length>100||
          workflows.some(w=>typeof w?.path!=="string"||typeof w?.state!=="string")){
          coverage.push({repository,state:"workflows-unavailable"});continue;
        }
        const workflow=config.workflows.find(name=>workflows.some(w=>w.state==="active"&&w.path===".github/workflows/"+name));
        if(!workflow){coverage.push({repository,state:"no-matching-workflow"});continue}
        selected.push({repository,workflow});coverage.push({repository,workflow,state:"selected"});
      }catch{coverage.push({repository,state:"workflows-unavailable"})}
    }
  }else{
    coverage.push(...discovered.repositories.map(({repository})=>({repository,state:"deferred" as const})));
  }
  const review=selected.length?await reviewRepositories(store,{repositories:selected},{...options,token}):null;
  const byRepo=new Map(review?.checked.map(row=>[row.repository,row])??[]);
  return {
    ...discovered,coverage:coverage.map(row=>({...row,workflowCheck:byRepo.get(row.repository)?.status??null})),
    partial:discovered.enumeration!=="complete"||coverage.some(row=>row.state==="workflows-unavailable"||row.state==="deferred")||
      !!review?.checked.some(row=>row.status==="unavailable")||!!review?.awaitingJobEvidence.length,
    review,
  };
}
