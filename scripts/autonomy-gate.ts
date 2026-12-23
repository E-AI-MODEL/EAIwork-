/** Judge one stored build. Trial mode: writes a verdict, never commits or merges. */
import {lstat,readFile,readdir,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {GATE_FILES,GATE_LIMITS,GATE_ROOT,judgeCandidate} from "../packages/operations/src/autonomy-gate.ts";

const [dir,out]=process.argv.slice(2);
if(!dir||!out)throw new Error("usage: autonomy-gate.ts BUILD_DIR VERDICT_FILE");
const present=(await readdir(dir)).filter(f=>f!=="summary.json").sort();
let result:unknown;
if(!present.includes("worker.js"))result={format:"eaiwork-gate-verdict-v1",decision:"refuse",reason:"nothing-to-judge",checksPassed:false,merged:false};
else{
  const files:Record<string,string>={};
  for(const name of present){
    const info=await lstat(join(dir,name));
    if(!info.isFile()||info.size>GATE_LIMITS.maxFileBytes)throw new Error("unexpected build file");
    files[name]=await readFile(join(dir,name),"utf8");
  }
  let role="";try{role=String(JSON.parse(files["contract.json"]).role);}catch{/* The gate refuses it by name. */}
  // These are the changes such a build would make. A real pull request supplies its own list.
  const changes=GATE_FILES.map(f=>({status:"A",path:GATE_ROOT+role+"/"+f}));
  result=await judgeCandidate({role,files,changes},{enabled:process.env.AUTONOMY_ENABLED,admittedToday:0});
}
await writeFile(out,JSON.stringify(result,null,2)+"\n",{flag:"wx"});
console.log(JSON.stringify(result));
