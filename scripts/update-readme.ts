import {readFileSync,writeFileSync,existsSync,readdirSync} from "node:fs";
import {pathToFileURL,fileURLToPath} from "node:url";
import {WORKER_BLUEPRINTS} from "../packages/operations/src/catalog.ts";
import {catalogueRecipeIds,legacyCatalogueRecipeIds,reviewedCatalogueMaterial} from "../packages/operations/src/catalogue-builder.ts";
import {catalogLink} from "../packages/operations/src/catalog-links.ts";
import {createHash} from "node:crypto";
import {factoryInventory,type InventoryState} from "../packages/operations/src/factory-inventory.ts";

export const START="<!-- eaiwork:generated-status:start -->";
export const END="<!-- eaiwork:generated-status:end -->";
export const ORG_START="<!-- eaiwork:generated-architecture:start -->";
export const ORG_END="<!-- eaiwork:generated-architecture:end -->";
const root=new URL("../",import.meta.url);
const organisation=await factoryInventory(fileURLToPath(root));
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
  {name:"Twice-daily GitHub pilot",file:".github/workflows/repo-review.yml",test:"tests/repo-review-checkpoint.test.ts",
    scope:"Defines two scheduled rounds for two public repositories, with journal restore. The workflow file does not prove a live run."},
  {"name":"Catalogue candidate recovery","file":"packages/operations/src/catalogue-builder.ts","test":"tests/catalogue-builder.test.ts","scope":"Builds approved missing packages and quarantines byte or contract drift; a separate reviewer checks the checkpoint."},
  {"name":"Candidate factory and supervisors","file":".github/workflows/candidate-factory.yml","test":"tests/candidate-cohort.test.ts","scope":"Historical fixed cohorts of 100 text-processing variants each, independently reviewed. Once exhausted, the workflow reports no new implementation. Three trial supervisors coordinated local candidate tasks in the first cohort."},
  {"name":"Catalogue role factory","file":".github/workflows/catalogue-role-factory.yml","test":"tests/catalogue-role-factory.test.ts","scope":"Builds one missing reviewed role, verifies exact source and retains the original certificate. Reports no new implementation when no reviewed recipe remains."},
  {"name":"New-role proposal pair","file":"packages/operations/src/catalogue-proposals.ts","test":"tests/catalogue-proposals.test.ts","scope":"The local model drafts an existing gap assignment and separate novel-role proposal. Both remain inert until reviewed code and independent fixtures are approved."},
  {name:"Strict build contract",file:"packages/operations/src/build-contract.ts",test:"tests/build-contract.test.ts",
    scope:"Turns a role proposal into closed input and output shapes, examples and refusals. Incomplete, contradictory or duplicate contracts are refused. A contract grants no status or permission."},
  {name:"Autonomous worker builder",file:"packages/operations/src/autonomous-builder.ts",test:"tests/autonomous-builder.test.ts",
    scope:"One local model writes code for a contract, another writes its own version without seeing it, and both must agree on generated inputs. The code runs as a black box that never receives the expected answers. Output is a tested candidate, not an admitted worker."},
  {name:"Autonomy gate",file:"packages/operations/src/autonomy-gate.ts",test:"tests/autonomy-gate.test.ts",
    scope:"Judges an autonomously built candidate without a model: paths, contract, source, cases, hashes, repeated answers and deliberate faults. A fixed set of bad candidates must stay refused. It records a verdict and does not merge."},
  {name:"Contract drafter and seed contracts",file:"packages/operations/src/contract-drafter.ts",test:"tests/contract-drafter.test.ts",
    scope:"Drafts a contract with a local model in small steps and keeps only examples it answers the same way twice. Six hand-written seed contracts give the builder a start; they contain no implementation."},
  {name:"Autonomous loop",file:"packages/operations/src/autonomy-round.ts",test:"tests/autonomy-round.test.ts",
    scope:"Scheduled hourly at minute 47 UTC. With AUTONOMY_ENABLED set to true, a bounded loop stores gate-accepted workers on autonomy/workers, rechecks and repairs failures, and can promote a tested set to main at most once a day. This grants no production execution rights."},
  {name:"Factory work by factory workers",file:"packages/operations/src/factory-round.ts",test:"tests/factory-round.test.ts",
    scope:"Plans and checks build rounds with admitted workers in the isolated runner. Fixed code verifies each answer; a refused answer stops the tasks that depend on it. Every run leaves a hash-chained receipt."},
  {name:"README maintenance",file:".github/workflows/readme-sync.yml",test:"tests/readme-status.test.ts",
    scope:"Rebuilds this section and proposes a README-only change if it is out of date."},
] as const;

/** Static checkout inventory only. Runtime reuse is recorded in reviewed round.json artifacts. */
function candidateRows(){
  const modern=new Set<string>(),legacy=new Set<string>();
  for(const id of catalogueRecipeIds()){
    const older=legacyCatalogueRecipeIds().includes(id);
    const dir=(older?"evidence/legacy-catalogue-shelf/catalogue/":"evidence/catalogue-role-factory/")+id;
    if(!existsSync(new URL(dir,root)))continue;
    const source=readFileSync(new URL(dir+"/worker.ts",root),"utf8");
    const manifest=JSON.parse(readFileSync(new URL(dir+"/manifest.json",root),"utf8"));
    const certificate=JSON.parse(readFileSync(new URL(dir+"/certificate.json",root),"utf8"));
    readFileSync(new URL(dir+"/contract.json",root),"utf8");
    readFileSync(new URL(older?"evidence/legacy-catalogue-shelf/public.pem":dir+"/public.pem",root),"utf8");
    const hash=createHash("sha256").update(source).digest("hex");
    if(source!==reviewedCatalogueMaterial(id).source||manifest.role!==id||manifest.sourceSha256!==hash||certificate.body?.subject?.sourceSha256!==hash)
      throw new Error("stored candidate proof mismatch: "+id);
    (older?legacy:modern).add(id);
  }
  return {modern,legacy};
}
/** Folder names only. The ledger test checks that each folder is explained by a recorded round. */
function autonomousRows(){
  const dir=new URL("generated/workers/",root);
  return existsSync(dir)?readdirSync(dir).filter(n=>/^[a-z0-9-]+$/.test(n)).sort():[];
}
export function renderBuildStatus(read=(path:string)=>readFileSync(new URL(path,root),"utf8")){
  const keep=features.map(f=>{
    if(!read(f.file).trim()||!read(f.test).trim())throw new Error("empty README reference: "+f.name);
    return "| "+f.name+" | "+f.scope+" | [Code]("+f.file+") · [Tests]("+f.test+") |";
  });
  const recipeCount=catalogueRecipeIds().length;
  const inventory=candidateRows();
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
    "### How EAIwork develops its own worker catalogue",
    "",
    "Every hour, GitHub Actions starts the catalogue factory on main (minute 23 UTC; scheduling may be delayed). The factory restores the last independently reviewed shelf, verifies the exact candidate code and contracts, and runs existing reviewed workers on the next local build plan. Dependencies control eligibility; the resource planner selects within the budget. A separate job verifies the new candidate and its fixtures, retaining the original certificates. A successful scheduled round automatically stages missing packages and the regenerated README into a durable candidate branch and draft PR, if repository policy permits. The next round reuses verified prior packages for internal planning without waiting for production admission. No model-generated proposal or uploaded code is executed; every executable recipe and test is pinned in the checkout. Main and production release remain a separate decision.",
    "",
    "Follow [scheduled builds and independent review](https://github.com/E-AI-MODEL/EAIwork-/actions/workflows/catalogue-role-factory.yml) · [automatic candidate staging](.github/workflows/catalogue-candidate-pr.yml) · [README maintenance](.github/workflows/readme-sync.yml). Each round records input/output, worker-source and receipt hashes, selection, blocked dependencies, build result and independent review. An empty round explicitly reports no new implementation; an unavailable prior shelf or failed check stops the chain.",
    "",
    "| Part | What it does | Evidence |",
    "| --- | --- | --- |",
    ...keep,
    "",
    "**Worker catalogue:** "+links.length+" of "+WORKER_BLUEPRINTS.length+
      " roles have explicit code links. Separately, "+recipeCount+" roles have reviewed candidate recipes. The checkout stores "+inventory.modern.size+" current factory role packages and "+inventory.legacy.size+" earlier catalogue role packages, plus three earlier trial supervisors. These groups can overlap; none is a count of active workers.",
    "",
    "**Autonomously built packages stored in this checkout:** "+(autonomousRows().map(id=>"["+id+"](generated/workers/"+id+"/)").join(", ")||"none")+". Storage does not grant execution rights outside the factory's own isolated rounds. See [the autonomous builder](docs/autonomous-builder.md) and its [workflow runs](https://github.com/E-AI-MODEL/EAIwork-/actions/workflows/autonomous-builder.yml) for separate build and promotion evidence.",
    "",
    "The [role inventory below](#architecture-and-worker-map) distinguishes stored packages from linked components and plans. Actual invocation and collaboration are documented in the latest reviewed round, not inferred from storage.",
    "",
    "**Release boundary:** the fixed-recipe catalogue factory stages draft PRs; the separate autonomous builder has a switch-controlled, bounded promotion and rollback path for generated packages. Neither establishes unrestricted worker creation, general-purpose orchestration or production deployment.",
    "A full live scan across private and public repositories is not established by this overview.",
    "",
    "See [repository intake and worker setup](docs/repository-intake.md). This section is generated with `npm run readme:update`.",
  ].join("\n");
}

const STATE:Record<InventoryState,string>={used:"Used by the factory",ready:"Ready for factory use, not used yet","out-of-service":"Out of service",component:"Component",
  "recipe-waiting":"Reviewed recipe, no package","seed-waiting":"Contract written, not built yet",design:"Design only"};
/** The organisation as receipts show it. An arrow exists only between tasks that this code connects. */
function operational(){
  const by=(task:string)=>organisation.rows.find(r=>r.tasks.includes(task)),node=(id:string,label:string,task:string)=>{const r=by(task);return "    "+id+"[\""+label+"<br/>"+(r?r.id+" · "+r.accepted+"×":"no receipt here yet")+"\"]"+(r?"":":::none");};
  const usable=organisation.rows.filter(r=>r.state==="used"||r.state==="ready").sort((a,b)=>Number(b.state==="used")-Number(a.state==="used")||Number(b.origin==="generated")-Number(a.origin==="generated")||(a.id<b.id?-1:1));
  return [
    "### Organisation in operation",
    "",
    "Built from the ledger, packages and receipts in this checkout. A number is the count of accepted runs of the stored version. Each round adds its receipt to [autonomy/workers](https://github.com/E-AI-MODEL/EAIwork-/tree/autonomy/workers/generated); this page follows when a role changes status, at most once a day.",
    "",
    "\x60\x60\x60mermaid",
    "flowchart TB",
    "  classDef none stroke-dasharray: 4 4",
    "  subgraph MACRO[\"Macro · trusted code, no worker\"]",
    "    ROUND[\"Factory round: reads state, checks every answer, acts on it\"]",
    "    GATE[\"Gate and ledger: admit, switch off, promote\"]",
    "  end",
    "  subgraph PLAN[\"Micro · plan the round\"]",
    node("SCOPE","Separate local work from decisions","scope-work"),
    node("PROGRESS","Integrate progress of earlier builds","measure-progress"),
    node("CHOOSE","Choose builds within budget","choose-builds"),
    "  end",
    "  BUILD[\"Builder: two local models, isolated tests\"]",
    "  subgraph CHECK[\"Micro · check the round\"]",
    node("FORM","Check build records","check-records"),
    node("SOURCES","Compare sources","compare-sources"),
    node("DELIVERY","Compare planned and delivered","compare-delivery"),
    node("BACKLOG","Integrate the backlog","write-backlog"),
    node("TRACE","Report provenance","report-provenance"),
    "  end",
    "  ROUND --> SCOPE & PROGRESS",
    "  SCOPE & PROGRESS --> CHOOSE --> BUILD --> FORM --> SOURCES --> DELIVERY --> BACKLOG --> TRACE",
    "  DELIVERY -->|eligible builds| GATE",
    "  BACKLOG -->|next round| ROUND",
    "  GATE -->|admitted workers| ROUND",
    "\x60\x60\x60",
    "",
    "| Worker | Made by | Version | Status | Accepted runs | Refused | Last run |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...usable.map(r=>"| ["+r.id+"]("+r.source+") | "+(r.origin==="generated"?"the factory itself":"reviewed recipe")+" | "+r.version+" | "+STATE[r.state]+" | "+r.accepted+" | "+r.refused+" | "+(r.lastRun??"–")+" |"),
    "",
    organisation.rounds.length?"**Recorded factory rounds:** "+organisation.rounds.length+". Latest: run "+organisation.rounds.at(-1)!.run+", chose "+(organisation.rounds.at(-1)!.chosen.join(", ")||"nothing")+".":"**Recorded factory rounds:** none on this branch yet.",
    ...(organisation.gaps.length?["","**Capabilities the last round missed:** "+organisation.gaps.map(g=>"\x60"+g.taskKind+"\x60 for "+g.neededFor).join(", ")+"."]:[]),
    "",
    "The "+organisation.supervisors.names.length+" earlier trial supervisors ("+organisation.supervisors.names.join(", ")+") are the same code under different names ("+organisation.supervisors.implementations+" implementation). The factory loop does not use them.",
    "",
  ];
}

export function renderArchitecture(){
  const phaseNames={plannen:"Planning",zoeken:"Discovery",analyseren:"Analysis",uitvoeren:"Execution",controleren:"Review",samenvoegen:"Integration"} as const;
  const englishRole=(id:string)=>id.split("-").map(part=>({websearch:"Web search",api:"API",typescript:"TypeScript",sql:"SQL",html:"HTML",css:"CSS"} as Record<string,string>)[part]??part).join(" ").replace(/^./,ch=>ch.toUpperCase());
  const rows=organisation.rows.map(r=>"| "+phaseNames[r.group as keyof typeof phaseNames]+" | "+englishRole(r.id)+" | \x60"+r.taskKind+"\x60 | "+(r.source?"["+STATE[r.state]+"]("+r.source+")":STATE[r.state])+" |");
  return [
  "## Architecture and worker map",
  "",
  ...operational(),
    ...[
  "### Intended organisation",
  "",
  "The design the project works toward. A box here is not a claim that it runs.",
  "",
  "<details>",
  "<summary>Complete target organogram and worker lifecycle</summary>",
  "",
  "```mermaid",
  "flowchart TB",
  "  subgraph ENTRY[\"Intake and direction\"]",
  "    OWNER[\"Owner: intent, limits and release rules\"]",
  "    SIGNAL[\"Job intake: approved requests and repository signals\"]",
  "    CLOCK[\"GitHub Actions: scheduled and on-demand trigger\"]",
  "  end",
  "  subgraph MACRO[\"Macro · govern the mission\"]",
  "    PLAN[\"Chief planner: goal, expected result and boundaries\"]",
  "    REVIEW_PLAN[\"Replanner: adjust when evidence or work changes\"]",
  "    MISSION[\"Mission plan: phases, dependencies, budget and stop rules\"]",
  "  end",
  "  subgraph MICRO[\"Micro · organise one phase\"]",
  "    PHASE[\"Phase planner: decompose, order and allocate work\"]",
  "    DISPATCH[\"Orchestrator and scheduler: assign and resume\"]",
  "    REGISTRY[\"Registry: version, contract, adapter and authority\"]",
  "    FOUND{\"Eligible worker available?\"}",
  "    INTEGRATE[\"Integrator: assemble, check consistency and hand off\"]",
  "  end",
  "  subgraph NANO[\"Nano · one bounded action\"]",
  "    INPUT[\"Scoped task or isolated AtomCapsule\"]",
  "    WORK[\"Worker: search, analyse, produce or check\"]",
  "    OUTPUT[\"Typed result and execution receipt\"]",
  "  end",
  "  subgraph FACTORY[\"Parallel Factory · create and maintain workers\"]",
  "    NEED[\"Build backlog: capability gap, defect or drift\"]",
  "    SPEC[\"Builder planner: define contract, scope and candidate version\"]",
  "    BUILD[\"Builder or repair worker: produce code and build proof\"]",
  "    PACK[\"Candidate: code, contract, test manifest and certificate\"]",
  "    CHECK[\"Independent checker: run separate tests against exact version\"]",
  "    ADMIT{\"Meets scoped release policy?\"}",
  "    HOLD[\"Hold: repair, quarantine or request a decision\"]",
  "  end",
  "  subgraph RECORD[\"Evidence, accountability and interfaces\"]",
  "    OPS[\"Operations journal: assignments, outcomes and checkpoints\"]",
  "    EVIDENCE[\"Evidence engine: provenance and derived claim status\"]",
  "    MONITOR[\"Monitor: contract drift, quality and missing capacity\"]",
  "    GHUI[\"GitHub run summaries, artifacts and release evidence\"]",
  "    DOCS[\"README organogram and role catalogue\"]",
  "  end",
  "  OWNER --> SIGNAL",
  "  CLOCK --> SIGNAL",
  "  SIGNAL --> PLAN",
  "  PLAN --> MISSION",
  "  REVIEW_PLAN --> MISSION",
  "  MISSION --> PHASE",
  "  PHASE --> DISPATCH",
  "  REGISTRY --> DISPATCH",
  "  DISPATCH --> FOUND",
  "  FOUND -->|eligible| INPUT",
  "  FOUND -->|gap| NEED",
  "  INPUT --> WORK",
  "  WORK --> OUTPUT",
  "  OUTPUT --> INTEGRATE",
  "  INTEGRATE --> OPS",
  "  INTEGRATE -->|changed premise or constraint| REVIEW_PLAN",
  "  INTEGRATE -->|deliverable| OWNER",
  "  CLOCK -->|build round| NEED",
  "  NEED --> SPEC",
  "  SPEC --> BUILD",
  "  BUILD --> PACK",
  "  PACK --> CHECK",
  "  CHECK --> ADMIT",
  "  OWNER -->|defines policy| ADMIT",
  "  ADMIT -->|approved for scope| REGISTRY",
  "  ADMIT -->|not approved| HOLD",
  "  HOLD -->|repair proposal| NEED",
  "  DISPATCH -->|checkpoint| OPS",
  "  OPS -->|resume| DISPATCH",
  "  OUTPUT --> OPS",
  "  WITNESS[\"Independent source or registered check\"]",
  "  OPS -->|only as a registered input| WITNESS",
  "  WITNESS -->|derived evidence only| EVIDENCE",
  "  OPS --> MONITOR",
  "  EVIDENCE --> MONITOR",
  "  MONITOR -->|drift or gap| NEED",
  "  MONITOR -->|block affected version| HOLD",
  "  OPS --> GHUI",
  "  PACK --> GHUI",
  "  CHECK --> GHUI",
  "  REGISTRY -.-> DOCS",
  "```",
  "",
  "| Level | Responsibility | Handoff |",
  "| --- | --- | --- |",
  "| Macro | Own the mission: original intent, boundaries, expected result and replan decisions. | A phase plan with dependencies, permissions, budget and stop conditions. |",
  "| Micro | Decompose a phase, find authorised workers, supervise execution and integrate outputs. | Work orders down; typed results, blocked tasks and decisions back up. |",
  "| Nano | Perform one bounded action, or independently check one result. A model receives only its scoped input. | Result or explicit stop, with a receipt for the exact worker version and inputs. |",
  "| Factory | Turn capability gaps into candidate contracts, code and tests. The Builder does not admit its own output. | Candidate package to a separate checker; release binds the approved version and rights. |",
  "| Control | Track versions, drift, proofs and recovery. Keep execution success separate from evidence strength. | Verified records to the registry and journal; repair or quarantine goes back to the Factory. |",
  "",
  "**Worker lifecycle:** need → contract → candidate code → build tests and certificate → separate check → scoped admission → execution → monitoring → repair, replacement or retirement.",
  "",
  "**Execution paths:** local deterministic adapters for bounded data work; isolated AtomCapsules for model tasks; repository/project probes for code and CI metadata; GitHub Actions for schedules, build jobs and artifacts. They share the mission, registry and evidence principles, but an execution path does not inherit another path’s permissions.",
  "",
  "See [mission plans](packages/operations/src/missions.ts), [Orchestrator and Builder](docs/orchestrator-builder.md), [worker isolation](docs/worker-isolation.md), [candidate factory](docs/candidate-factory.md), [repository intake](docs/repository-intake.md) and [live evidence checks](packages/operations/src/live-worker-coverage.ts).",
  "",
  "</details>",
  "",
  "<details>",
  "<summary>All catalogue roles, grouped by phase, with checkout status</summary>",
  "",
  "\"Used\" needs an accepted receipt for exactly the stored version. \"Component\" is code in this repository that the factory loop does not call.",
  "",
  "| Phase | Catalogue role | Task type | Status here |",
  "| --- | --- | --- | --- |"
],
    ...rows,
    ...[
  "",
  "</details>",
  "",
  "The architecture section and role list are checked by `npm run readme:check`. Regenerate the role list with `npm run readme:update`."
],
  ].join("\n");
}

export function replaceStatus(readme:string,status:string,start=START,end=END){
  const first=readme.indexOf(start), last=readme.indexOf(end);
  if(first<0||last<first||readme.indexOf(start,first+start.length)!==-1||
     readme.indexOf(end,last+end.length)!==-1||status.includes(start)||status.includes(end))
    throw new Error("README must contain exactly one ordered status block");
  const eol=readme.includes("\r\n")?"\r\n":"\n";
  return readme.slice(0,first+start.length)+eol+status.replaceAll("\n",eol)+eol+readme.slice(last);
}

function main(){
  const mode=process.argv[2]??"--check";
  if(process.argv.length>3||!["--check","--write"].includes(mode))throw new Error("use --check or --write");
  const file=new URL("README.md",root);
  const old=readFileSync(file,"utf8");
  const updated=replaceStatus(replaceStatus(old,renderBuildStatus()),renderArchitecture(),ORG_START,ORG_END);
  if(updated===old){console.log("README already matches the repository");return}
  if(mode==="--check"){
    console.error("README generated sections are stale. Run npm run readme:update.");
    process.exitCode=1;return;
  }
  writeFileSync(file,updated,"utf8");console.log("Updated the generated README status and architecture blocks");
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main();
