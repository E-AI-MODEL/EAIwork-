/** round DATA BUILDS FACTORY_DIR | verify DATA. Planning and checking live in scripts/factory-round.ts. Works on files only; scripts/autonomy-publish.sh does the Git work. */
import {appendFileSync} from "node:fs";
import {runRound,verifyStore} from "../packages/operations/src/autonomy-round.ts";
import {readFile} from "node:fs/promises";
import {join} from "node:path";

const [mode,data,builds,factoryDir]=process.argv.slice(2),env=process.env;
if(!data)throw new Error("usage: autonomy-round.ts round|verify DATA [BUILDS FACTORY_DIR]");
if(mode==="verify"){
  const s=await verifyStore(data);console.log(JSON.stringify({entries:s.entries,workers:Object.fromEntries(Object.entries(s.workers).map(([k,v])=>[k,v.status]))}));
}else if(mode==="round"&&builds){
  const target=env.RESUME?.trim();
  // Missing is null, not undefined: without a checked factory round nothing new is admitted.
  const factory=await readFile(join(factoryDir??"","check.json"),"utf8").then(t=>JSON.parse(t),e=>{if(e.code==="ENOENT")return null;throw e;});
  const report=await runRound({factory,data,builds,enabled:env.AUTONOMY_ENABLED,run:env.GITHUB_RUN_ID??"0",at:new Date().toISOString(),
    ...(target?{resume:{target,person:env.GITHUB_ACTOR??""}}:{})});
  const line=JSON.stringify({enabled:report.enabled,checked:report.checked.length,events:report.events.map(e=>e.type+":"+("role" in e?e.role:e.target)),notes:report.notes});
  if(env.GITHUB_STEP_SUMMARY)appendFileSync(env.GITHUB_STEP_SUMMARY,"## Autonomy round\n```json\n"+line+"\n```\n");
  console.log("::notice title=Autonomy round::"+line);
}else throw new Error("unknown mode");
