import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {END,START,ORG_END,ORG_START,renderArchitecture,renderBuildStatus,replaceStatus} from "../scripts/update-readme.ts";

const file=(name:string)=>readFileSync(new URL("../"+name,import.meta.url),"utf8");

test("checked-in README contains the exact generated status, not invented live proof",()=>{
  const text=file("README.md"), status=renderBuildStatus();
  assert.equal(replaceStatus(text,status),text);
  assert.match(status,/7 of 56 roles/);
  assert.match(status,/Twice-daily GitHub pilot.*does not prove a live run/);
  assert.match(status,/Automatic CI candidate build.*does not repair/);
  assert.match(status,/bounded promotion and rollback path/);
});

test("README generation preserves hand-written text and fails on duplicate or missing markers",()=>{
  const manuallyWritten="Introduction.\r\n"+START+"\r\nold\r\n"+END+"\r\nLong reference.\r\n";
  assert.equal(replaceStatus(manuallyWritten,"new\nsecond"),
    "Introduction.\r\n"+START+"\r\nnew\r\nsecond\r\n"+END+"\r\nLong reference.\r\n");
  assert.throws(()=>replaceStatus(START+"\n"+START+"\n"+END,"new"),/exactly one/);
  assert.throws(()=>replaceStatus("no markers","new"),/exactly one/);
  assert.throws(()=>renderBuildStatus(path=>path.includes("ci-triage.ts")?"":file(path)),/empty README reference/);
});

test("repo-owned README sync is main-only and does not commit anything other than README",()=>{
  const y=file(".github/workflows/readme-sync.yml");
  assert.match(y,/github\.repository == 'E-AI-MODEL\/EAIwork-' && github\.ref == 'refs\/heads\/main'/);
  assert.match(y,/git add -- README\.md/);
  assert.match(y,/evidence\/catalogue-role-factory\/\*\*/);
  assert.match(y,/git diff --cached --name-only/);
  assert.match(y,/gh pr create/);
  assert.doesNotMatch(y,/pull_request_target|--force|pr merge|push origin main/);
  assert.match(file(".github/workflows/ci.yml"),/npm run readme:check/);
});

test("top-level README architecture is generated and lists every catalogue task once",async()=>{
  const text=file("README.md"), map=renderArchitecture();
  assert.equal(replaceStatus(text,map,ORG_START,ORG_END),text);
  const {WORKER_BLUEPRINTS}=await import("../packages/operations/src/catalog.ts");
  for(const role of WORKER_BLUEPRINTS)for(const task of role.taskKinds){
    const mentions=map.split("\n").filter(l=>l.startsWith("| ")&&l.includes("\x60"+task+"\x60"));
    assert.equal(mentions.length,1,task);
  }
  assert.match(map,/flowchart TB/);
  assert.match(map,/micro|Micro/);
  assert.match(map,/approved for scope/);
  assert.match(map,/Intended organisation/);
  assert.match(map,/Resource planner.*(Used by the factory|Ready for factory use)/);
  assert.match(map,/Web search.*Design only/);
  assert.match(map,/3 earlier trial supervisors .*\(1 implementation\)/);
  // A worker counts as used only when a receipt for its stored bytes exists.
  const {factoryInventory}=await import("../packages/operations/src/factory-inventory.ts");
  const {rows,rounds}=await factoryInventory(new URL("..",import.meta.url).pathname);
  assert.ok(rows.every(r=>(r.state==="used")===(r.accepted>0)));if(!rounds.length)assert.ok(rows.every(r=>r.state!=="used"));
  for(const [,diagram] of map.matchAll(/\x60\x60\x60mermaid\n([\s\S]+?)\n\x60\x60\x60/g)){
    const anchors=new Set([...diagram.matchAll(/\b([A-Z_]+)(?:\[|\{)"/g)].map(x=>x[1]));
    for(const [,from,to] of diagram.matchAll(/^  ([A-Z_]+) (?:-->|-\.\->)(?:\|[^|]*\|)? ([A-Z_]+)$/gm))
      assert.ok(anchors.has(from)&&anchors.has(to),from+" to "+to);
  }
});

test("the model precedes the compact map and worker output does not raise evidence directly",()=>{
  const text=file("README.md"), map=renderArchitecture();
  assert.ok(text.indexOf("## The model")<text.indexOf(ORG_START));
  assert.ok(text.indexOf("## System shape")<text.indexOf(ORG_START));
  assert.ok(text.indexOf(ORG_END)<text.indexOf("## Run it locally"));
  assert.match(map,/OUTPUT --> OPS/);
  assert.doesNotMatch(map,/OUTPUT -->[^\n]*EVIDENCE/);
  assert.equal((map.match(/\n<details>/g)??[]).length,2);
});

test("autonomous scheduling is hourly and documentation distinguishes storage from authority",()=>{
  assert.match(file(".github/workflows/autonomous-builder.yml"),/cron: '47 \* \* \* \*'/);
  assert.match(renderBuildStatus(),/Scheduled hourly at minute 47 UTC/);
  assert.match(renderBuildStatus(),/Storage does not grant execution rights/);
  assert.doesNotMatch(renderArchitecture(),/\| (plannen|zoeken|analyseren|uitvoeren|controleren|samenvoegen) \|/);
});
