import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";

test("every action is pinned to a commit, and no commit is claimed by two different actions",()=>{
  const dir=new URL("../.github/workflows/",import.meta.url),owner=new Map<string,string>();let seen=0;
  for(const f of readdirSync(dir))for(const m of readFileSync(new URL(f,dir),"utf8").matchAll(/^\s*(?:- )?uses:\s*["']?([^\s"'#]+)/gm)){
    if(m[1].startsWith("./"))continue;seen++;
    const [name,sha]=m[1].split("@"),repo=name.split("/").slice(0,2).join("/");
    assert.match(sha??"",/^[0-9a-f]{40}$/,f+": "+m[1]);
    // A copied commit of another action made pr-backlog-audit fail before its first step.
    assert.equal(owner.get(sha)??repo,repo,f+": "+m[1]);owner.set(sha,repo);
  }
  assert.ok(seen>50);
});
test("no workflow runs a script straight from the internet",()=>{
  const dir=new URL("../.github/workflows/",import.meta.url);
  for(const f of readdirSync(dir))assert.doesNotMatch(readFileSync(new URL(f,dir),"utf8"),/(curl|wget)[^\n]*\|\s*(sudo\s+)?(ba)?sh\b/,f);
});
