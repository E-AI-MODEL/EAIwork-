import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { AddressInfo } from "node:net";
import { makeServer } from "../packages/server/src/server.ts";
import { SignedFileAnchorWitness } from "../packages/server/src/witness.ts";
import { inspectOwnerRelease, parseOwnerReleaseConfig } from "../packages/operations/src/owner-release.ts";

const head = "1".repeat(40), merge = "2".repeat(40), old = "3".repeat(40);
const repo = "E-AI-MODEL/website", pr = 99, site = "<main>Lescheck</main>";
const live = { url: "https://eaimodel.nl/tools/lescheck/", commitSha: merge,
  sha256: createHash("sha256").update(site).digest("hex") };
const source = { ownerActorId: "person:owner", repository: repo, pullRequest: pr,
  deployEnvironment: "theory7-prod", live, budget: { maxExtraCents: 0, maxModelCalls: 2 },
  receipts: [
    { role: "Dot", commitSha: head, detail: "Opdracht verdeeld", sourceUrl: "https://github.com/" + repo + "/pull/99" },
    { role: "Claude", commitSha: old, detail: "Eerdere review", sourceUrl: "https://claude.ai/chat/a" },
  ] };

function fakeGitHub({ deployed = "success", merged = true, brokenReview = false } = {}) {
  const calls: string[] = [];
  const github = async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(new URL(url).origin, "https://api.github.com");
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    const path = new URL(url).pathname.replace("/repos/" + repo, "");
    if (path === "/pulls/99") return Response.json({
      number: pr, title: "EAI Lescheck", state: merged ? "closed" : "open",
      draft: !merged, merged, merge_commit_sha: merged ? merge : old,
      head: { sha: head }, base: { repo: { full_name: repo } },
    });
    if (path === "/pulls/99/reviews") return brokenReview ? new Response("",{status:403}) : Response.json([
      { id: 21, user: { login: "reviewer" }, state: "APPROVED", commit_id: old, body: "secret body" },
      { id: 22, user: { login: "reviewer" }, state: "CHANGES_REQUESTED", commit_id: head, body: "secret body" },
    ]);
    if (path === "/actions/runs") return Response.json({ total_count: 3, workflow_runs: [
      { id: 11, name: "Nieuwe tests", head_sha: head, repository: { full_name: repo }, status: "in_progress" },
      { id: 12, name: "Oude tests", head_sha: old, repository: { full_name: repo }, status: "completed", conclusion: "success" },
      { id: 13, name: "Ander project", head_sha: head, repository: { full_name: "someone/other" }, status: "completed", conclusion: "success" },
    ] });
    if (path === "/deployments") {
      assert.equal(new URL(url).searchParams.get("sha"), merge);
      assert.equal(new URL(url).searchParams.get("environment"), "theory7-prod");
      return Response.json([
        { id: 101, sha: merge, environment: "theory7-prod" },
        { id: 102, sha: old, environment: "theory7-prod" },
        { id: 103, sha: merge, environment: "github-pages" },
      ]);
    }
    if (path === "/deployments/101/statuses") return Response.json([{state: deployed}]);
    throw new Error("unexpected request");
  };
  return { github, calls };
}

test("filters to the PR head, keeps review scope, and separates deployment from checked live bytes", async () => {
  const { github, calls } = fakeGitHub();
  const view = await inspectOwnerRelease(parseOwnerReleaseConfig(source), {
    github, token: "secret github token",
    live: async (url, init) => {
      assert.equal(url, live.url);
      assert.equal(new Headers(init.headers).get("authorization"), null);
      assert.equal(init.redirect, "error");
      return new Response(site);
    },
  });
  assert.equal(view.ci.items.length, 1);
  assert.equal(view.ci.items[0].status, "in_progress");
  assert.deepEqual(view.review.items.map(row => row.scope), ["other-or-unknown", "head"]);
  assert.equal(view.deployment.items.length, 1);
  assert.equal(view.live.status, "configured-digest-matched");
  assert.equal(view.publicationAllowedByThisView, false);
  assert.ok(calls.every(url => !url.includes("secret")));
  assert.doesNotMatch(JSON.stringify(view), /secret|Oude tests|Ander project/);
});

test("incomplete publish, non-merged draft, old digest, and denial do not become proof", async () => {
  let liveCalls = 0;
  const reader = async () => { liveCalls++; return new Response("wrong bytes"); };
  const failed = await inspectOwnerRelease(parseOwnerReleaseConfig(source),
    { github: fakeGitHub({ deployed: "failure", brokenReview: true }).github, live: reader });
  assert.equal(failed.live.status, "not-verified");
  assert.equal(failed.review.status, "source-unavailable");
  const draft = await inspectOwnerRelease(parseOwnerReleaseConfig(source),
    { github: fakeGitHub({ merged: false }).github, live: reader });
  assert.equal(draft.live.status, "not-verified");
  assert.equal(draft.deployment.status, "not-configured-or-not-merged");
  const stale = await inspectOwnerRelease(parseOwnerReleaseConfig({ ...source, live: { ...live, commitSha: old } }),
    { github: fakeGitHub().github, live: reader });
  assert.equal(stale.live.status, "not-verified");
  assert.equal(liveCalls, 0);
  const mismatch = await inspectOwnerRelease(parseOwnerReleaseConfig(source),
    { github: fakeGitHub().github, live: reader });
  assert.equal(mismatch.live.status, "digest-mismatch");
});

test("rejects untrusted target and out-of-scope configuration", () => {
  assert.throws(() => parseOwnerReleaseConfig({ ...source, repository: "../website" }));
  assert.throws(() => parseOwnerReleaseConfig({ ...source, live: { ...live, url: "https://eaimodel.nl.evil.test/" } }));
  assert.throws(() => parseOwnerReleaseConfig({ ...source, live: { ...live, url: "https://eaimodel.nl@evil.test/" } }));
  assert.throws(() => parseOwnerReleaseConfig({ ...source, live: { ...live, url: "https://eaimodel.nl:999/" } }));
  assert.throws(() => parseOwnerReleaseConfig({ ...source, receipts: [{ ...source.receipts[0], sourceUrl: "javascript:alert(1)" }] }));
});

test("owner endpoint authenticates before remote reads and never appends to journals", async t => {
  const dir = mkdtempSync(join(tmpdir(),"eai-owner-"));
  const keys = generateKeyPairSync("ed25519");
  const witness = new SignedFileAnchorWitness(join(dir,"witness"),
    keys.privateKey.export({format:"pem",type:"pkcs8"}).toString(),
    keys.publicKey.export({format:"pem",type:"spki"}).toString());
  const pack = JSON.parse(readFileSync(new URL("../packs/sow-demo/pack.json",import.meta.url),"utf8"));
  const { github, calls } = fakeGitHub({ merged:false });
  const owner = "x".repeat(40), other = "y".repeat(40), background = "z".repeat(40);
  const { server, operations, store } = makeServer({ dir:join(dir,"evidence"), operationsDir:join(dir,"ops"),
    schedulerIntervalMs:0, pack, witness, ownerRelease:parseOwnerReleaseConfig(source), githubActionReader:github,
    tokens:{
      [owner]:{actor:{kind:"person",id:"person:owner"},access:{read:"*",write:[],audit:true}},
      [other]:{actor:{kind:"person",id:"person:other"},access:{read:"*",write:[],audit:true}},
      [background]:{actor:{kind:"system",id:"person:owner"},access:{read:"*",write:[],audit:true}},
    },
  });
  await new Promise<void>(resolve => server.listen(0,"127.0.0.1",resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => { rmSync(dir,{recursive:true,force:true}); resolve(); })));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const get = (path: string, token?:string, method = "GET") => fetch(base+path,{
    method, headers:token?{authorization:"Bearer "+token}:undefined,
  });
  const shell = await get("/owner");
  assert.equal(shell.status,200);
  assert.match(shell.headers.get("content-security-policy") ?? "", /nonce-|frame-ancestors/);
  assert.doesNotMatch(await shell.text(), /person:owner|E-AI-MODEL\/website|theory7-prod/);
  assert.equal((await get("/owner/release")).status,401);
  assert.equal((await get("/owner/release",other)).status,403);
  assert.equal((await get("/owner/release",background)).status,403);
  assert.equal((await get("/owner/release",owner,"POST")).status,405);
  assert.equal((await get("/owner/release?repo=unexpected",owner)).status,400);
  assert.equal(calls.length,0);
  const journal = () => ({ ops:operations!.snapshot().history, evidence:store.events,
    files:readdirSync(join(dir,"ops")).map(name=>readFileSync(join(dir,"ops",name),"utf8")) });
  const before = journal(), ok = await get("/owner/release",owner);
  assert.equal(ok.status,200);
  assert.equal(ok.headers.get("cache-control"),"no-store");
  const body = await ok.json() as any;
  assert.equal(body.pull.headSha,head);
  assert.equal(body.mission,null);
  assert.equal(body.budget.measuredExtraCents,null);
  assert.deepEqual(journal(),before);
});
