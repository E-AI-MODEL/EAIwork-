/** One inventory for README, organogram and audits. It only reports what files and receipts in this checkout show. */
import {readFile,readdir} from "node:fs/promises";
import {join} from "node:path";
import {WORKER_BLUEPRINTS} from "./catalog.ts";
import {catalogLink} from "./catalog-links.ts";
import {hasCatalogueRecipe} from "./catalogue-builder.ts";
import {sha256} from "./build-contract.ts";
import {seedContracts} from "./seed-contracts.ts";
import {loadFactoryWorkers} from "./factory-workers.ts";
import {loadBundles} from "./autonomy-round.ts";

export type InventoryState="used"|"ready"|"out-of-service"|"component"|"recipe-waiting"|"seed-waiting"|"design";
export type InventoryRow={id:string;name:string;group:string;taskKind:string;state:InventoryState;origin:string|null;version:string|null;source:string|null;
  accepted:number;refused:number;tasks:string[];lastRun:string|null};
export async function factoryInventory(root:string){
  const workers=await loadFactoryWorkers(root),{bundles}=await loadBundles(root),receipts=bundles.flatMap(b=>b.receipts.map(r=>({...r,run:b.run})));
  const seeds=new Set(seedContracts().map(c=>c.role));
  const rows=WORKER_BLUEPRINTS.map((b):InventoryRow=>{
    const w=workers.ready.find(x=>x.id===b.id),mine=receipts.filter(r=>r.worker===b.id),good=mine.filter(r=>r.result==="accepted"),link=catalogLink(b.id);
    // Only runs of exactly these bytes count as use of this version.
    const now=good.filter(r=>w&&r.sourceSha256===w.sourceSha256);
    return {id:b.id,name:b.name,group:b.group,taskKind:b.taskKinds[0],origin:w?.origin??null,version:w?.version??null,
      state:w?(now.length?"used":"ready"):workers.rejected.some(r=>r.id===b.id)?"out-of-service":link?"component":hasCatalogueRecipe(b.id)?"recipe-waiting":seeds.has(b.id)?"seed-waiting":"design",
      source:w?.origin==="generated"?"generated/workers/"+b.id+"/worker.js":link?.module??null,
      accepted:now.length,refused:mine.length-good.length,tasks:[...new Set(now.map(r=>r.task))],lastRun:now.at(-1)?.run??null};
  });
  for(const r of rows)if(r.origin==="signed-package")
    r.source=(["dependency-mapper","source-deduplicator","statistics-analyzer","source-versioner","delivery-check"].includes(r.id)?"evidence/legacy-catalogue-shelf/catalogue/":"evidence/catalogue-role-factory/")+r.id+"/worker.ts";
  // Three names for the same bytes are one implementation.
  const control=join(root,"evidence/legacy-catalogue-shelf/control"),supervisors=await Promise.all((await readdir(control)).sort().map(async id=>({id,hash:sha256(await readFile(join(control,id,"worker.ts"),"utf8"))})));
  return {rows,rounds:bundles.map(b=>({run:b.run,seq:b.seq,receipts:b.receipts.length,accepted:b.receipts.filter(r=>r.result==="accepted").length,
      chosen:((b.decisions.plan as any)?.selected??[]) as string[],eligible:(b.decisions.eligible??[]) as string[]})),
    gaps:((bundles.at(-1)?.decisions.assignments??[]) as {taskKind:string;neededFor:string;role:string|null}[]),
    supervisors:{names:supervisors.map(s=>s.id),implementations:new Set(supervisors.map(s=>s.hash)).size}};
}
