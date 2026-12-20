import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {WORKER_BLUEPRINTS} from "../packages/operations/src/catalog.ts";
import {catalogLink} from "../packages/operations/src/catalog-links.ts";

export const START="<!-- eaiwork:generated-status:start -->";
export const END="<!-- eaiwork:generated-status:end -->";
const root=new URL("../",import.meta.url);
const features=[
  {name:"GitHub account intake",file:"packages/operations/src/account-intake.ts",test:"tests/account-intake.test.ts",
    scope:"Finds visible repositories and reports skipped or unavailable checks."},
  {name:"CI triage",file:"packages/operations/src/ci-triage.ts",test:"tests/ci-triage.test.ts",
    scope:"Records failed jobs against a run and commit. Does not claim to know the cause."},
  {name:"Worker inventory",file:"packages/operations/src/repo-intake.ts",test:"tests/worker-catalog.test.ts",
    scope:"Distinguishes designs, linked code, registered versions and runtime availability."},
  {name:"TypeScript source builder",file:"packages/operations/src/source-worker-builder.ts",test:"tests/source-worker-builder.test.ts",
    scope:"Generates executable candidates from reviewed text operations and tests the exact source."},
  {name:"Automatic CI candidate build",file:"packages/operations/src/ci-source-worker.ts",test:"tests/ci-source-worker.test.ts",
    scope:"Builds, tests and admits one fixed local CI worker against its version contract and source hash. It does not repair the target repository."},
  {name:"Worker certificate",file:"packages/operations/src/worker-certificate.ts",test:"tests/worker-certificate.test.ts",
    scope:"Can sign and verify a worker version’s contract, exact source and fixture results with a configured trusted key."},
  {name:"Live worker coverage check",file:"packages/operations/src/live-worker-coverage.ts",test:"tests/live-worker-coverage.test.ts",
    scope:"Separately checks worker certificates and hosted evidence on the same commit. Incomplete coverage is not merge-ready."},
  {name:"Daily GitHub pilot",file:".github/workflows/repo-review.yml",test:"tests/repo-review-checkpoint.test.ts",
    scope:"Schedules a two-repository public pilot with journal restore. The workflow file does not prove a live run."},
  {name:"README maintenance",file:".github/workflows/readme-sync.yml",test:"tests/readme-status.test.ts",
    scope:"Rebuilds this section and proposes a README-only change if it is out of date."},
] as const;

export function renderBuildStatus(read=(path:string)=>readFileSync(new URL(path,root),"utf8")){
  const keep=features.map(f=>{
    if(!read(f.file).trim()||!read(f.test).trim())throw new Error("empty README reference: "+f.name);
    return "| "+f.name+" | "+f.scope+" | [Code]("+f.file+") · [Tests]("+f.test+") |";
  });
  const links=WORKER_BLUEPRINTS.flatMap(role=>{
    const ref=catalogLink(role.id);
    if(!ref)return [];
    if(!read(ref.module).includes(ref.entry)||!read(ref.test).trim())
      throw new Error("catalog reference no longer matches "+role.id);
    return [role];
  });
  return [
    "## What works today",
    "",
    "This overview describes what is in this checkout. It is not a live deployment or worker count.",
    "",
    "| Part | What it does | Evidence |",
    "| --- | --- | --- |",
    ...keep,
    "",
    "**Worker catalogue:** "+links.length+" of "+WORKER_BLUEPRINTS.length+
      " roles point to implementation and tests. The other "+
      (WORKER_BLUEPRINTS.length-links.length)+" have no reviewed code link. A link does not make a worker runnable.",
    "",
    "**Not connected end to end:** general-purpose worker creation and release, and automatic merge, deployment and rollback.",
    "A full live scan across private and public repositories is not established by this overview.",
    "",
    "See [repository intake and worker setup](docs/repository-intake.md). This section is generated with `npm run readme:update`.",
  ].join("\n");
}

export function replaceStatus(readme:string,status:string){
  const first=readme.indexOf(START), last=readme.indexOf(END);
  if(first<0||last<first||readme.indexOf(START,first+START.length)!==-1||
     readme.indexOf(END,last+END.length)!==-1||status.includes(START)||status.includes(END))
    throw new Error("README must contain exactly one ordered status block");
  const eol=readme.includes("\r\n")?"\r\n":"\n";
  return readme.slice(0,first+START.length)+eol+status.replaceAll("\n",eol)+eol+readme.slice(last);
}

function main(){
  const mode=process.argv[2]??"--check";
  if(process.argv.length>3||!["--check","--write"].includes(mode))throw new Error("use --check or --write");
  const file=new URL("README.md",root);
  const old=readFileSync(file,"utf8");
  const updated=replaceStatus(old,renderBuildStatus());
  if(updated===old){console.log("README already matches the repository");return}
  if(mode==="--check"){
    console.error("README status is stale. Run npm run readme:update.");
    process.exitCode=1;return;
  }
  writeFileSync(file,updated,"utf8");console.log("Updated the generated README status block");
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main();
