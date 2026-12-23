/**
 * Ask the local model for one inert proposal and store it, or store why it was refused.
 * A refused proposal says nothing about the commit under test, so it does not fail the job.
 * An unreachable model, an unexpected model or any other error still does.
 */
import {appendFileSync} from "node:fs";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {dirname} from "node:path";
import {pathToFileURL} from "node:url";
import {expandNovelCatalogueSeed,nextCatalogueAssignment,proposalOutcome,proposeCatalogueSpecification,proposeNovelCatalogueSeed} from "../packages/operations/src/catalogue-proposals.ts";

export async function runProposal(mode:string,round:number,out:string,seedFile?:string){
  const work:Record<string,()=>Promise<unknown>>={
    assignment:()=>proposeCatalogueSpecification(round),
    seed:()=>proposeNovelCatalogueSeed(round),
    detail:async()=>expandNovelCatalogueSeed(round,JSON.parse(await readFile(seedFile??"","utf8")).role),
  };
  if(!Object.hasOwn(work,mode)||!Number.isSafeInteger(round)||round<1||!out)throw new Error("usage: catalogue-proposal.ts assignment|seed|detail ROUND OUT [SEED]");
  const result=await proposalOutcome(work[mode]);
  const stored=result.valid?result.value:{round,mode,...(mode==="assignment"?{role:nextCatalogueAssignment(round).role}:{}),
    status:"no-valid-proposal",issue:result.issue,executed:false,admitted:false};
  await mkdir(dirname(out),{recursive:true});
  await writeFile(out,JSON.stringify(stored,null,2)+"\n",{flag:"wx"});
  return result;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [mode,round,out,seed]=process.argv.slice(2),result=await runProposal(mode,Number(round),out,seed);
  // Fixed codes only; generated text stays in the stored file.
  const line=result.valid?"valid inert proposal stored; nothing executed or released":"no valid proposal: "+result.issue;
  if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,"valid="+result.valid+"\n");
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,"## Proposal: "+mode+"\n"+line+"\n");
  console.log("::notice title=Proposal "+mode+"::"+line);
}
