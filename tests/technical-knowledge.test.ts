import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync,mkdtempSync,cpSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fromMarkdown,generateKnowledge,loadKnowledge,searchKnowledge,taskKnowledge,knowledgeAware} from "../packages/operations/src/technical-knowledge.ts";
import type {Ask} from "../packages/operations/src/build-contract.ts";
const dir=new URL("../technical-knowledge/",import.meta.url);
const fixture=()=>readdirSync(new URL("records/",dir)).map(file=>({file,text:readFileSync(new URL("records/"+file,dir),"utf8")}));
const edit=(r:{file:string;text:string},fn:(m:any)=>void)=>{const m=/^<!-- metadata\n([\s\S]+?)\n-->\n\n([\s\S]+)$/.exec(r.text)!;const meta=JSON.parse(m[1]);fn(meta);return {file:meta.id+".md",text:"<!-- metadata\n"+JSON.stringify(meta,null,2)+"\n-->\n\n"+m[2]};};

test("Markdown is canonical and generated index deterministic regardless of file order",()=>{
 const index=loadKnowledge(),records=fixture();
 assert.deepEqual(index,fromMarkdown());assert.deepEqual(generateKnowledge(records.reverse()),index);
 assert.throws(()=>generateKnowledge([...records,records[0]!]),/duplicate knowledge/);
 const root=mkdtempSync(join(tmpdir(),"knowledge-stale-"));
 try{cpSync(dir,root,{recursive:true});writeFileSync(join(root,"index.json"),"{}");assert.throws(()=>loadKnowledge(root),/index stale/);}finally{rmSync(root,{recursive:true,force:true});}
});

test("exact, keyword and single-edit search return source citations without grant",()=>{
 const index=loadKnowledge();
 const exact=searchKnowledge(index,"retrieval-scope-ranking");assert.equal(exact.selected[0]?.id,"retrieval-scope-ranking");
 const fuzzy=searchKnowledge(index,"retrieva");assert.equal(fuzzy.selected[0]?.id,"retrieval-scope-ranking");
 const keyword=searchKnowledge(index,"integer range",{role:"schema-check",taskKind:"schema-check",phase:"build",capability:"code-generation"});
 assert.equal(keyword.selected[0]?.id,"closed-contract-range");assert.match(keyword.selected[0]!.sha256,/^[a-f0-9]{64}$/);assert.equal(keyword.authority,"advisory-only");
 assert.equal(searchKnowledge(index,"the and of").selected.length,0);
 assert.equal(searchKnowledge(index,"unrelatedzz").selected.length,0);
});

test("metadata, stale, disputed and related replacement records reject rather than grant context",()=>{
 const index=loadKnowledge();
 for(const filter of [{role:"websearch"},{taskKind:"web-search"},{phase:"review"},{capability:"web.search"}])
   assert.ok(searchKnowledge(index,"closed-contract-range",filter).rejected.some(r=>r.id==="closed-contract-range"&&r.reason==="out-of-scope"));
 const records=fixture();
 for(const status of ["stale","disputed"]){
   const altered=generateKnowledge(records.map(r=>r.file==="closed-contract-range.md"?edit(r,m=>m.status=status):r));
   const hits=searchKnowledge(altered,"closed-contract-range");
   assert.ok(hits.rejected.some(r=>r.id==="closed-contract-range"&&r.reason===status));
   assert.ok(!hits.selected.some(r=>r.id==="closed-contract-range"));
 }
 const altered=generateKnowledge(records.map(r=>r.file==="solver-unknown-not-pass.md"?edit(r,m=>m.supersedes=["closed-contract-range"]):r));
 assert.ok(searchKnowledge(altered,"closed-contract-range").rejected.some(r=>r.id==="closed-contract-range"&&r.reason==="superseded"));
});

test("candidate lesson is visible but cannot enter writer context; two actual assignments receive different notes",async()=>{
 const index=loadKnowledge();
 const phase=taskKnowledge(index,{role:"phase-integrator",taskKind:"phase-integrate",purpose:"Integrate phase results with integer ranges and ordered manifest"},"contract");
 const result=taskKnowledge(index,{role:"result-integrator",taskKind:"result-integrate",purpose:"Integrate results with source lineage and evidence references"},"build");
 assert.ok(phase.rejected.some(r=>r.id==="phase-range-retry-lesson"&&r.reason==="candidate"));
 assert.ok(!phase.selected.some(r=>r.id==="phase-range-retry-lesson"));
 assert.notDeepEqual(phase.selected.map(r=>r.id),result.selected.map(r=>r.id));
 let captured=""; const mock:Ask=async req=>{captured=req.user;return "{}";};
 await knowledgeAware(mock,phase,true)({system:"Fixed contract",user:"Role: phase-integrator",attempt:1});
 assert.ok(captured.includes("Optional, source-inspected"));assert.ok(!captured.includes("phase-integrator-part-8ffb10a3"));
 const first=captured;
 await knowledgeAware(mock,result)({system:"Fixed contract",user:"Write the contract implementation",attempt:1});
 assert.notEqual(captured,first);
 await knowledgeAware(mock,phase,true)({system:"Fixed contract",user:"Rule: return count",attempt:1});
 assert.equal(captured,"Rule: return count");
});
