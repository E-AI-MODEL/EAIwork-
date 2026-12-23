/** plan DATA | round DATA BUILDS | verify DATA. Works on files only; scripts/autonomy-publish.sh does the Git work. */
import {appendFileSync} from "node:fs";
import {loadLedger,planBuilds,runRound,verifyStore} from "../packages/operations/src/autonomy-round.ts";
import {readLedger} from "../packages/operations/src/autonomy-ledger.ts";

const [mode,data,builds]=process.argv.slice(2),env=process.env;
if(!data)throw new Error("usage: autonomy-round.ts plan|round|verify DATA [BUILDS]");
if(mode==="plan"){
  const jobs=planBuilds(readLedger(await loadLedger(data)));
  if(env.GITHUB_OUTPUT)appendFileSync(env.GITHUB_OUTPUT,"matrix="+JSON.stringify({include:jobs})+"\n");
  console.log(jobs.map(j=>j.id).join("\n"));
}else if(mode==="verify"){
  const s=await verifyStore(data);console.log(JSON.stringify({entries:s.entries,workers:Object.fromEntries(Object.entries(s.workers).map(([k,v])=>[k,v.status]))}));
}else if(mode==="round"&&builds){
  const target=env.RESUME?.trim();
  const report=await runRound({data,builds,enabled:env.AUTONOMY_ENABLED,run:env.GITHUB_RUN_ID??"0",at:new Date().toISOString(),
    ...(target?{resume:{target,person:env.GITHUB_ACTOR??""}}:{})});
  const line=JSON.stringify({enabled:report.enabled,checked:report.checked.length,events:report.events.map(e=>e.type+":"+("role" in e?e.role:e.target)),notes:report.notes});
  if(env.GITHUB_STEP_SUMMARY)appendFileSync(env.GITHUB_STEP_SUMMARY,"## Autonomy round\n```json\n"+line+"\n```\n");
  console.log("::notice title=Autonomy round::"+line);
}else throw new Error("unknown mode");
