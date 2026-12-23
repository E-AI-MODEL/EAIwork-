/** A candidate branch is DATA only. Never check it out or import its code. */
import {deepStrictEqual} from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {lstat,readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {catalogueRecipeIds,legacyCatalogueRecipeIds} from "../packages/operations/src/catalogue-builder.ts";
import {reviewShelf} from "./catalogue-role-factory.ts";
const sha=/^[0-9a-f]{40}$/;
const files=["worker.ts","contract.json","manifest.json","certificate.json","public.pem"];
const git=(cwd:string,args:string[])=>execFileSync("git",args,{cwd,maxBuffer:2_000_000,timeout:30000,stdio:["ignore","pipe","pipe"]});
export async function restoreDurableCatalogue(root:string,receiptPath:string,runId:string,sourceSha:string,cwd=process.cwd()){
  if(!/^[1-9][0-9]{0,18}$/.test(runId)||!sha.test(sourceSha))throw new Error("invalid expected run identity");
  const st=await lstat(receiptPath);
  if(!st.isFile()||st.size>16000)throw new Error("invalid staging receipt");
  const r=JSON.parse(await readFile(receiptPath,"utf8"));
  if(r.status!=="staged"||r.sourceRunId!==runId||r.sourceMainSha!==sourceSha||r.checkoutSha!==sourceSha||
    typeof r.candidateCommit!=="string"||!sha.test(r.candidateCommit)||typeof r.candidateTree!=="string"||!sha.test(r.candidateTree)||
    r.candidateBranch!=="candidate-factory/tree-"+r.candidateTree||!Array.isArray(r.candidateRoles)||!r.candidateRoles.length||
    new Set(r.candidateRoles).size!==r.candidateRoles.length||r.candidateRoles.some((id:unknown)=>typeof id!=="string"||!catalogueRecipeIds().includes(id)||legacyCatalogueRecipeIds().includes(id)))throw new Error("staging receipt does not match expected source and allowed candidate roles");
  // The actual remote ref is checked, not merely a hash in a downloaded document.
  const ref="refs/heads/"+r.candidateBranch;
  const remote=git(cwd,["ls-remote","--heads","origin",ref]).toString().trim();
  let selected=r.candidateCommit,status="durable-candidate-restored";
  if(!remote){
    // A merged candidate branch may have been deleted. In that case the pinned main
    // checkout must contain all the exact package bytes or we stop, not rebuild.
    selected=git(cwd,["rev-parse","HEAD"]).toString().trim();status="durable-main-restored";
  }else{
    deepStrictEqual(remote,r.candidateCommit+"\t"+ref,"candidate branch differs from receipt");
    git(cwd,["fetch","--no-tags","--depth=1","origin",ref]);
    deepStrictEqual(git(cwd,["rev-parse","FETCH_HEAD"]).toString().trim(),r.candidateCommit);
    const object=git(cwd,["cat-file","-p",r.candidateCommit]).toString();
    const header=object.split("\n\n")[0].split("\n");
    deepStrictEqual(header.filter(x=>x.startsWith("tree ")),["tree "+r.candidateTree]);
    deepStrictEqual(header.filter(x=>x.startsWith("parent ")),["parent "+sourceSha]);
  }
  const reviewed=await reviewShelf(root),known=new Set(reviewed.map(x=>x.role));
  const recovered:{path:string,bytes:Buffer}[]=[];
  for(const id of r.candidateRoles){
    if(!known.has(id))throw new Error("durable role is not in verified prior shelf");
    for(const file of files){
      const path=join(root,id,file),bytes=git(cwd,["show",selected+":evidence/catalogue-role-factory/"+id+"/"+file]);
      deepStrictEqual(bytes,await readFile(path),"durable package differs from reviewed prior shelf");
      recovered.push({path,bytes});
    }
  }
  // Rehydrate from repository object bytes only after every check passes.
  for(const x of recovered)await writeFile(x.path,x.bytes);
  return {status,sourceRunId:runId,candidateCommit:r.candidateCommit,restoredCommit:selected,candidateBranch:r.candidateBranch,roles:r.candidateRoles,files:recovered.length};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [root,receipt,run,sha]=process.argv.slice(2);
  if(!root||!receipt||!run||!sha)throw new Error("shelf, receipt, prior run and main SHA required");
  console.log(JSON.stringify(await restoreDurableCatalogue(root,receipt,run,sha)));
}
