#!/usr/bin/env node
import {createPublicKey} from "node:crypto";
import {inspectLiveWorkerCoverage,liveWorkerInventory} from "../../operations/src/live-worker-coverage.ts";
import {verifyWorkerBundle,workerIssuerFromEnvironment} from "../../operations/src/worker-certificate.ts";
import {join} from "node:path";
import {executeCiCandidate,type RepositoryWorkerPlan} from "../../operations/src/ci-source-worker.ts";
import { readFileSync } from "node:fs";
import { agreement, coverage, distribution, lintPack, propagate, replay, reviewSignals, runRules, weakestLink } from "../../core/src/index.ts";
import { Store } from "../../server/src/store.ts";
import { SignedFileAnchorVerifier, SignedFileAnchorWitness } from "../../server/src/witness.ts";
import {reviewCatalogueCheckpoint} from "../../operations/src/catalogue-reviewer.ts";
import {buildCatalogueWorker,reconcileCatalogueWorkers} from "../../operations/src/catalogue-builder.ts";
import {buildTextWorker} from "../../operations/src/source-worker-builder.ts";
import {discoverAccountRepositories,reviewAccount} from "../../operations/src/account-intake.ts";
import {reviewLoop} from "../../operations/src/repo-review-loop.ts";
import {reviewRepositories} from "../../operations/src/ci-triage.ts";
import {collectRepoIntake,workerDirectory} from "../../operations/src/repo-intake.ts";
import {builtinInventoryForState} from "../../operations/src/execution.ts";
import { OpsStore } from "../../operations/src/store.ts";
import { runProjectCheck, projectCheckHistory } from "../../project-engine/src/ops-runner.mjs";

const [cmd, ...args] = process.argv.slice(2);
const now = process.env.EAI_NOW ?? new Date().toISOString().slice(0, 10);
const readJson = (f: string) => JSON.parse(readFileSync(f, "utf8"));
const readLog = (f: string) => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const validFor = (p: any) => Object.fromEntries(p.atoms.filter((a: any) => a.valid_for_days).map((a: any) => [a.id, a.valid_for_days]));
const usage = `usage:
  eai lint-pack <pack.json>
  eai replay <pack.json> <events.jsonl>
  eai explain <pack.json> <events.jsonl> <atom>
  eai report <pack.json> <events.jsonl> [goal-atom,...]
  eai agree <answersA.json> <answersB.json>      (two observers, {atom: value})
  eai project-check <project-dir> <site|app|code|docs> <operations-dir> [run-id] [--retry]\n  eai verify-local <data-dir>
  eai verify-log <data-dir> <witness-dir> <public-key.pem>
  eai bootstrap-witness <data-dir> <witness-dir> <private-key.pem> <public-key.pem>`;

if (cmd === "lint-pack") {
  const problems = lintPack(readJson(args[0]));
  problems.forEach((x) => console.log("PROBLEM", x));
  console.log(problems.length ? `${problems.length} problem(s)` : "pack ok");
  process.exit(problems.length ? 1 : 0);
} else if (cmd === "replay") {
  const p = readJson(args[0]);
  const r = replay(readLog(args[1]), now, validFor(p));
  for (const a of p.atoms) console.log(a.id.padEnd(12), (r.derived[a.id]?.status ?? "unknown").padEnd(11), a.question);
  for (const f of runRules(p.rules ?? [], r.state, r.derived)) console.log(`FLAG [${f.flag}] ${f.rule}: ${f.message}`);
  for (const x of propagate(p, r.derived)) console.log(`SHAKY ${x.message}`);
  for (const x of r.rejected) console.log(`REJECTED event ${x.id}: ${x.reason}`);
  console.log("checksum", r.checksum.slice(0, 12));
} else if (cmd === "explain") {
  const p = readJson(args[0]);
  const r = replay(readLog(args[1]), now, validFor(p));
  const d = r.derived[args[2]];
  console.log(args[2], "->", d?.status ?? "unknown");
  if (d) console.log(" rule:", d.rule, d.basis.length ? `(carried by ${d.basis.join(", ")})` : "");
  (d?.reasons ?? []).forEach((x) => console.log(" -", x));
  if (d?.next) console.log(" next status needs:", d.next);
  const answeredBy = r.state[args[2]]?.answeredBy;
  if (answeredBy) console.log(" answer proposed by", `${answeredBy.kind}/${answeredBy.id}`);
  r.state[args[2]]?.lowered.forEach((x) => console.log(" confidence lowered:", x));
  r.state[args[2]]?.evidence.forEach((e) => console.log(" evidence", e.id, `${e.observer.kind}/${e.mode}`, e.lineage));
} else if (cmd === "report") {
  const p = readJson(args[0]);
  const r = replay(readLog(args[1]), now, validFor(p));
  const dist = distribution(p, r.derived);
  for (const c of p.clusters) console.log(c.title.padEnd(14), Object.entries(dist[c.id]).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(", "));
  const goals = (args[2] ?? "").split(",").filter(Boolean);
  if (goals.length) {
    console.log("\nweakest link for", goals.join(", "));
    weakestLink(p, r.derived, goals).forEach((x) => console.log(" ", x.status.padEnd(11), x.atom, x.question));
  }
  const cv = coverage(p, r.state, r.derived);
  cv.notes.forEach((x) => console.log("REVIEW", x));
  reviewSignals(p, r.state, r.derived).forEach((x) => console.log("REVIEW", x.message));
  console.log("\nNothing flagged means not detected, not safe.");
} else if (cmd === "agree") {
  const r = agreement(readJson(args[0]), readJson(args[1]));
  console.log(`n=${r.n} agreement=${(r.percent * 100).toFixed(0)}% kappa=${r.kappa.toFixed(2)}`);
  r.disagreements.forEach((x) => console.log("  disagree on", x, "-> split the atom or rewrite the question"));
} else if (cmd === "project-check") {
  const [folder,goal,operationsDir,runId,flag]=args;
  if(!folder||!["site","app","code","docs"].includes(goal)||!operationsDir||
     args.length>5||(flag!==undefined&&flag!=="--retry")||
     (flag==="--retry"&&!runId)){
    console.error(usage);process.exitCode=2;
  }else{
    const ops=new OpsStore(operationsDir);
    try{
      const result=await runProjectCheck(ops,folder,{
        goal,...(runId?{runId}:{}),allowRetry:flag==="--retry"
      });
      const recorded=projectCheckHistory(ops,result.runId);
      console.log("EAIgit projectcontrole",result.runId);
      console.log("Status:",result.status,"| nieuw:",result.executed.join(", ")||"geen",
        "| hergebruikt:",result.reused.join(", ")||"geen");
      console.log("Registraties:",recorded.length,"| journal:",ops.verify().ok?"intact":"fout");
      console.log("Gebruikstest en publicatie zijn niet uitgevoerd.");
      if(result.status!=="needs-human-review"){
        console.error("Geblokkeerd:",result.reason??"onbekend");
        process.exitCode=1;
      }
    }finally{ops.close();}
  }
} else if (cmd==="catalog-review" && args.length===3) {
  console.log(JSON.stringify(await reviewCatalogueCheckpoint(args[0],args[1],createPublicKey(readFileSync(args[2]))),null,2));
} else if (cmd==="catalog-reconcile" && (args.length===2||args.length===3)) {
  const issuer=await workerIssuerFromEnvironment(process.env);
  if(!issuer)throw new Error("catalogue recovery requires a trusted issuer");
  console.log(JSON.stringify(await reconcileCatalogueWorkers(args[0],args[1],issuer,args[2]?createPublicKey(readFileSync(args[2])):undefined),null,2));
} else if (cmd==="catalog-build" && args.length===2) {
  console.log(JSON.stringify(await buildCatalogueWorker(args[0],args[1],await workerIssuerFromEnvironment(process.env)),null,2));
} else if (cmd==="build-worker" && args.length===2) {
  console.log(JSON.stringify(await buildTextWorker(readJson(args[0]),args[1],await workerIssuerFromEnvironment(process.env)),null,2));
} else if(cmd==="verify-worker"&&args.length===3){
  console.log(JSON.stringify(await verifyWorkerBundle(args[0],args[1],createPublicKey(readFileSync(args[2]))),null,2));
} else if(cmd==="live-worker-inventory"&&args.length===0){
  console.log(JSON.stringify(liveWorkerInventory(),null,2));
} else if(cmd==="live-worker-check"&&args.length===5){
  const [commit,bundlesDir,issuer,workerKey,hostKey]=args;
  const result=await inspectLiveWorkerCoverage({commit,bundlesDir,issuer,
    workerPublicKey:createPublicKey(readFileSync(workerKey)),hostPublicKey:createPublicKey(readFileSync(hostKey)),
  });
  console.log(JSON.stringify(result,null,2));
  if(!result.mergeReady)process.exitCode=1;
} else if (cmd==="repo-discover" && args.length===1) {
  const result=await discoverAccountRepositories(readJson(args[0]),{token:process.env.EAI_INTAKE_READ_TOKEN});
  console.log(JSON.stringify(result,null,2));
  if(result.enumeration!=="complete")process.exitCode=1;
} else if ((cmd==="repo-intake"&&args.length===2)||(cmd==="repo-review"&&
    (args.length===2||args.length===4&&args[2]==="--watch-minutes"))) {
  const run=cmd==="repo-review"?reviewRepositories:collectRepoIntake;
  const issuer=cmd==="repo-review"?await workerIssuerFromEnvironment(process.env):undefined;
  const round=async()=>{
    const ops=new OpsStore(args[1]);
    try{
      const config=readJson(args[0]);
      const options={
        token:process.env.EAI_INTAKE_READ_TOKEN,inventory:builtinInventoryForState(ops.snapshot()),
      };
      let workerPlan:RepositoryWorkerPlan|undefined;
      const reportPlan=(value:RepositoryWorkerPlan)=>{workerPlan=value};
      if(cmd==="repo-review"&&config&&typeof config==="object"&&Object.hasOwn(config,"account")){
        const result=await reviewAccount(ops,config,options);
        const candidates=await executeCiCandidate(ops,(result.review?.current??[]).map(r=>({
          finding:r.finding,jobIds:r.failedJobs.map(j=>j.id),
        })),join(args[1],"candidates"),issuer,reportPlan);
        console.log(JSON.stringify({...result,workerPlan,candidates},null,2));
        if(args.length===2&&result.partial)process.exitCode=1;
      }else{
        const result=await run(ops,config,options);
        if("current" in result){
          const candidates=await executeCiCandidate(ops,result.current.map(r=>({
            finding:r.finding,jobIds:r.failedJobs.map(j=>j.id),
          })),join(args[1],"candidates"),issuer,reportPlan);
          console.log(JSON.stringify({...result,workerPlan,candidates},null,2));
        }else console.log(JSON.stringify(result,null,2));
        if(args.length===2&&(result.checked.some(r=>r.status==="unavailable")||
          ("awaitingJobEvidence" in result&&Array.isArray(result.awaitingJobEvidence)&&result.awaitingJobEvidence.length)))
          process.exitCode=1;
      }
    }finally{ops.close()}
  };
  if(args.length===2)await round();
  else{
    const controller=new AbortController();
    const stop=()=>controller.abort();
    process.once("SIGINT",stop);process.once("SIGTERM",stop);
    try{await reviewLoop(Number(args[3]),round,controller.signal)}
    finally{process.removeListener("SIGINT",stop);process.removeListener("SIGTERM",stop)}
  }
} else if (cmd === "worker-inventory" && args.length === 1) {
  const ops=new OpsStore(args[0]);
  try{
    const state=ops.snapshot();
    console.log(JSON.stringify(workerDirectory(state,builtinInventoryForState(state)),null,2));
  }finally{ops.close()}
} else if (cmd === "verify-local") {
  const v = new Store(args[0]).verify();
  console.log(v.ok ? "local log intact" : `local log broken at seq ${v.badAt}`);
  process.exit(v.ok ? 0 : 1);
} else if (cmd === "verify-log") {
  if (args.length < 3) { console.error(usage); process.exit(2); }
  const verifier = new SignedFileAnchorVerifier(args[1], readFileSync(args[2], "utf8"));
  const v = new Store(args[0], verifier).verify();
  console.log(v.ok ? "log and witness intact" : `verification failed at seq ${v.badAt}: ${v.reason ?? "local chain mismatch"}`);
  process.exit(v.ok ? 0 : 1);
} else if (cmd === "bootstrap-witness") {
  if (args.length < 4) { console.error(usage); process.exit(2); }
  const witness = new SignedFileAnchorWitness(args[1], readFileSync(args[2], "utf8"), readFileSync(args[3], "utf8"));
  const v = new Store(args[0]).bootstrapWitness(witness);
  console.log(v.ok ? "witness bootstrapped" : `bootstrap failed at seq ${v.badAt}: ${v.reason ?? "local chain mismatch"}`);
  process.exit(v.ok ? 0 : 1);
} else { console.error(usage); process.exit(2); }
