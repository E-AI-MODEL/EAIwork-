import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {END,START,renderBuildStatus,replaceStatus} from "../scripts/update-readme.ts";

const file=(name:string)=>readFileSync(new URL("../"+name,import.meta.url),"utf8");

test("checked-in README contains the exact generated status, not invented live proof",()=>{
  const text=file("README.md"), status=renderBuildStatus();
  assert.equal(replaceStatus(text,status),text);
  assert.match(status,/7 of 56 roles/);
  assert.match(status,/Daily GitHub pilot.*does not prove a live run/);
  assert.match(status,/Automatic CI candidate build.*does not repair/);
  assert.match(status,/automatic merge, deployment and rollback/);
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
  assert.match(y,/git diff --cached --name-only/);
  assert.match(y,/gh pr create/);
  assert.doesNotMatch(y,/pull_request_target|--force|pr merge|push origin main/);
  assert.match(file(".github/workflows/ci.yml"),/npm run readme:check/);
});
