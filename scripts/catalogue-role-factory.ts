/** Build one missing reviewed catalogue role per round; never execute uploaded source. */
import {deepStrictEqual,throws} from "node:assert/strict";
import {createHash,createPublicKey,generateKeyPairSync} from "node:crypto";
import {cp,lstat,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {buildCatalogueWorker,catalogueRecipeIds,legacyCatalogueRecipeIds,reviewedCatalogueMaterial} from "../packages/operations/src/catalogue-builder.ts";
import {cases} from "../packages/operations/src/catalogue-reviewer.ts";
import {verifyWorkerBundle} from "../packages/operations/src/worker-certificate.ts";
import {catalogueBuildQueue} from "../packages/operations/src/catalogue-build-queue.ts";
const issuerId="catalogue-role-fixtures";
const roles=()=>catalogueRecipeIds().filter(id=>!legacyCatalogueRecipeIds().includes(id));
const nextRole=(verified:string[])=>catalogueBuildQueue(verified).find(r=>r.state==="queued")?.role;
const names=["certificate.json","contract.json","manifest.json","public.pem","worker.ts"];
async function read(dir:string,name:string){
  const p=join(dir,name),s=await lstat(p);
  if(!s.isFile()||s.size>65536)throw new Error("invalid role evidence file");
  return readFile(p,"utf8");
}
export async function reviewRole(dir:string,id:string){
  if(!roles().includes(id)||!(await lstat(dir)).isDirectory())throw new Error("unknown role evidence");
  deepStrictEqual((await readdir(dir)).sort(),names);
  const m=reviewedCatalogueMaterial(id),source=await read(dir,"worker.ts");
  deepStrictEqual(source,m.source,"source drift");
  deepStrictEqual(JSON.parse(await read(dir,"contract.json")),m.contract);
  const manifest=JSON.parse(await read(dir,"manifest.json"));
  const sourceSha256=createHash("sha256").update(source).digest("hex");
  deepStrictEqual(manifest,{role:id,version:m.contract.version,sourceSha256,suite:m.suite,tests:{passed:m.total,total:m.total},status:"candidate-tested",requestedPermissions:[]});
  const proof=await verifyWorkerBundle(dir,issuerId,createPublicKey(await read(dir,"public.pem")));
  deepStrictEqual(proof.sourceSha256,sourceSha256);
  const fixture=cases[id];if(!fixture)throw new Error("missing separate reviewer fixture");
  const temp=await mkdtemp(join(tmpdir(),"catalogue-role-review-"));
  try{const local=join(temp,"worker.ts");await writeFile(local,m.source,{flag:"wx"});const {run}=await import(pathToFileURL(local).href);deepStrictEqual(run(structuredClone(fixture.input)),fixture.output);throws(()=>run(fixture.bad),/invalid catalogue input/);}finally{await rm(temp,{recursive:true,force:true});}
  return {role:id,sourceSha256:proof.sourceSha256,reviewChecks:2};
}
async function list(root:string){
  const rows=await readdir(root);const ids=rows.filter(id=>id!=="round.json");
  if(ids.some(id=>!roles().includes(id)))throw new Error("unknown role in shelf");
  return ids.sort();
}
export async function reviewShelf(root:string){
  const ids=await list(root),verified=[];for(const id of ids)verified.push(await reviewRole(join(root,id),id));return verified;
}
export async function buildRound(previous:string,out:string){
  const verified=await reviewShelf(previous);const already=new Set(verified.map(x=>x.role));
  const next=nextRole([...already]);
  await mkdir(out,{mode:0o700});
  for(const id of already)await cp(join(previous,id),join(out,id),{recursive:true,errorOnExist:true,force:false});
  if(next){const issuer={id:issuerId,...generateKeyPairSync("ed25519")};const dir=join(out,next);await buildCatalogueWorker(next,dir,issuer);await writeFile(join(dir,"public.pem"),issuer.publicKey.export({type:"spki",format:"pem"}),{flag:"wx"});}
  const result={state:next?"new-candidate-built":"no-new-implementation",newRole:next??null,previous: [...already].sort(),activations:0};
  await writeFile(join(out,"round.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"});return result;
}
export async function reviewRound(previous:string,out:string){
  const prior=await reviewShelf(previous),after=await reviewShelf(out);const before=prior.map(x=>x.role),ids=after.map(x=>x.role);
  for(const id of before)for(const name of names)deepStrictEqual(await read(join(previous,id),name),await read(join(out,id),name),"original evidence changed");
  const expected=nextRole(before);
  deepStrictEqual(ids,[...before,...expected?[expected]:[]].sort());
  const result={state:expected?"new-candidate-built":"no-new-implementation",newRole:expected??null,previous:before,activations:0};
  deepStrictEqual(JSON.parse(await read(out,"round.json")),result);
  return {...result,verified:after,queue:catalogueBuildQueue(ids)};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){const [mode,previous,out]=process.argv.slice(2);if(!previous||!out||resolve(previous)===resolve(out))throw new Error("separate paths required");if(mode==="build")console.log(JSON.stringify(await buildRound(previous,out)));else if(mode==="review")console.log(JSON.stringify(await reviewRound(previous,out)));else throw new Error("unknown mode");}
