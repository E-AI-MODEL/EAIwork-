/** Generate/check the index, or search the checked-in knowledge offline. */
import {writeFileSync} from "node:fs";
import {fromMarkdown,loadKnowledge,searchKnowledge} from "../packages/operations/src/technical-knowledge.ts";
const [mode,query,phase,role,taskKind,capability]=process.argv.slice(2);
if(mode==="write"){writeFileSync(new URL("../technical-knowledge/index.json",import.meta.url),JSON.stringify(fromMarkdown(),null,2)+"\n");}
else if(mode==="check"){console.log(loadKnowledge().sha256);}
else if(mode==="search"&&query){console.log(JSON.stringify(searchKnowledge(loadKnowledge(),query,{phase,role,taskKind,capability}),null,2));}
else throw new Error("usage: technical-knowledge.ts write|check|search QUERY [PHASE] [ROLE] [TASK_KIND] [CAPABILITY]");
