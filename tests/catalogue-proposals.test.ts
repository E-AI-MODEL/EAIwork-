import {test} from "node:test";
import assert from "node:assert/strict";
import {nextCatalogueAssignment,parseCatalogueSpecification,parseNovelRole,novelRoleProposal,parseNovelSeed,novelSeedRecord,parseNovelDetail,requestWithRepair,catalogueSpecificationSchema,CatalogueProposalError,proposalOutcome} from "../packages/operations/src/catalogue-proposals.ts";
import {OllamaOutputError} from "../packages/gateway/src/ollama-chat.ts";
test("catalogue build rounds rotate across missing roles without executing a proposal",()=>{
  const first=nextCatalogueAssignment(1);
  assert.ok(first.outstanding>30);
  const all=Array.from({length:first.outstanding},(_,i)=>nextCatalogueAssignment(i+1));
  assert.equal(new Set(all.map(x=>x.role)).size,all.length);
  assert.equal(nextCatalogueAssignment(all.length+1).role,first.role);
  assert.ok(all.every(x=>x.authorization==="proposal-only"));
  assert.ok(!all.some(x=>["delivery-check","dependency-mapper","repo-search"].includes(x.role)));
  assert.throws(()=>nextCatalogueAssignment(0),/invalid build round/);
});
test("only the five bounded proposal fields are accepted; no executable payload is passed on",()=>{
  const sample={operation:"Describe requirements",inputShape:"List of identifiers",outputShape:"List of labels",
    example:"One known identifier",counterexample:"One unknown identifier"};
  assert.deepEqual(parseCatalogueSpecification(JSON.stringify(sample)),sample);
  assert.throws(()=>parseCatalogueSpecification(JSON.stringify({...sample,commands:["run"]})),/unexpected-field/);
  assert.throws(()=>parseCatalogueSpecification(JSON.stringify({...sample,example:"<script>"})),/example:plain-text-required/);
  assert.throws(()=>parseCatalogueSpecification(JSON.stringify({...sample,example:"a".repeat(300)})),/example:length-3-to-180/);
});

const sample={operation:"Describe requirements",inputShape:"List of identifiers",outputShape:"List of labels",example:"One known identifier",counterexample:"One unknown identifier"};
const novel={roleId:"unit-conversion-auditor",taskKind:"unit-conversion-check",name:"Unit conversion auditor",group:"controleren",parentRole:"goal-reviewer",supportsRole:"statistics-analyzer",specialization:"Compare quantities only after unit normalization",reason:"Statistical analysis needs consistent quantity units before aggregation",inputShape:"Two numeric values and their units",outputShape:"Normalized values and mismatch status",check:"One metre equals one hundred centimetres; reject incompatible units",overlapRole:"data-quality-analyst",difference:"Checks the units and conversion, not general missing or duplicate values"};
test("existing parser has field-specific diagnostics, rejects duplicate keys, and schema matches length",()=>{
 assert.equal(catalogueSpecificationSchema().properties.operation.minLength,3);assert.equal(catalogueSpecificationSchema().properties.operation.maxLength,180);
 assert.deepEqual(parseCatalogueSpecification(JSON.stringify({...sample,example:"Ordinary typographic quotes – are valid"})),{...sample,example:"Ordinary typographic quotes – are valid"});
 assert.throws(()=>parseCatalogueSpecification(JSON.stringify({...sample,example:"x"})),/example:length-3-to-180/);
 assert.throws(()=>parseCatalogueSpecification(JSON.stringify({...sample,example:"https://example.test"})),/example:url-not-allowed/);
 assert.throws(()=>parseCatalogueSpecification(JSON.stringify(sample).replace("{",'{"example":"duplicate",')),/duplicate-field/);
 assert.throws(()=>parseCatalogueSpecification(JSON.stringify({...sample,example:["array"]})),/example:string-required/);
 assert.throws(()=>parseCatalogueSpecification("not JSON"),/non-json/);
});
test("novel role remains inert, names real missing work and existing contribution, rejects duplicates and authority",()=>{
 assert.deepEqual(parseNovelRole(JSON.stringify(novel)),novel);
 const result=novelRoleProposal(1,novel);assert.equal(result.executed,false);assert.equal(result.admitted,false);assert.deepEqual(result.requestedPermissions,[]);assert.equal(result.authorization,"proposal-only");assert.equal(result.dedupeKey,novelRoleProposal(2,novel).dedupeKey);
 assert.throws(()=>parseNovelRole(JSON.stringify({...novel,roleId:"resource-planner"})),/roleId:duplicate/);
 const sharedTask={...novel,roleId:"capacity-unit-auditor",taskKind:"capacity-plan",overlapRole:"resource-planner",difference:"Normalizes units before allocation, not allocation itself"};
 const shared=novelRoleProposal(1,parseNovelRole(JSON.stringify(sharedTask)));assert.equal(shared.role.roleId,"capacity-unit-auditor");assert.ok(shared.overlapSignals.some(x=>x.role==="resource-planner"&&x.signals.includes("shared-task")));
 assert.throws(()=>parseNovelRole(JSON.stringify({...novel,supportsRole:"unknown"})),/supportsRole:unknown-catalogue-role/);
 assert.throws(()=>parseNovelRole(JSON.stringify({...novel,parentRole:"unknown"})),/parentRole:unknown-catalogue-role/);
 assert.throws(()=>parseNovelRole(JSON.stringify({...novel,requestedPermissions:["write"]})),/unexpected-field/);
 assert.throws(()=>parseNovelRole(JSON.stringify(novel),[novel]),/roleId:duplicate/);
});
test("at most one repair uses safe field diagnostics; repeated failure and transport are never success",async()=>{
 const calls:unknown[]=[];const repaired=await requestWithRepair(async(attempt,issue)=>{calls.push([attempt,issue]);return parseCatalogueSpecification(JSON.stringify(attempt===1?{...sample,example:"x"}:sample));});assert.deepEqual(repaired,sample);assert.deepEqual(calls,[[1,undefined],[2,"example:length-3-to-180"]]);
 let attempts=0;await assert.rejects(requestWithRepair(async()=>{attempts++;throw new CatalogueProposalError("operation:missing");}),/repair-exhausted:operation:missing/);assert.equal(attempts,2);
 attempts=0;await assert.rejects(requestWithRepair(async()=>{attempts++;throw new Error("transport");}),/transport/);assert.equal(attempts,1);
});

test("existing and novel proposal calls exercise actual transport parser and repair",async t=>{
 const {proposeCatalogueSpecification,proposeNewCatalogueRole}=await import("../packages/operations/src/catalogue-proposals.ts");
 const messages:any[]=[];let calls=0;
 const response=(x:unknown)=>new Response(JSON.stringify(x),{headers:{"content-type":"application/json"}});
 t.mock.method(globalThis,"fetch",async(url:string,options:any)=>{
  if(url.endsWith("/api/tags"))return response({models:[{name:"qwen2.5-coder:3b",digest:"f72c60cabf6237b07f6e632b2c48d533cef25eda2efbd34bed21c5e9c01e6225"}]});
  assert.equal(url,"http://127.0.0.1:11434/api/chat");const body=JSON.parse(options.body);messages.push(body.messages);calls++;
  // Builder malformed once; repaired builder, fresh blind reviewer, then novel seed/detail.
  const {roleId,taskKind,supportsRole,reason,difference,...detail}=novel;
  const seed={roleId,taskKind,supportsRole,reason,difference};
  const {group,parentRole,overlapRole,...op}=detail;
  const payload=calls===1?{...sample,example:"x"}:calls===4?seed:calls===5?op:calls===6?{group,parentRole,overlapRole}:sample;
  return response({done:true,done_reason:"stop",message:{content:JSON.stringify(payload)}});
 });
 const existing=await proposeCatalogueSpecification(1);assert.equal(existing.executed,false);assert.equal(existing.admitted,false);assert.deepEqual(existing.builder,sample);assert.deepEqual(existing.reviewer,sample);
 assert.match(messages[1][0].content,/example:length-3-to-180/);assert.doesNotMatch(messages[2][0].content,/Previous response rejected/);
 const result=await proposeNewCatalogueRole(1);assert.equal(result.role.roleId,novel.roleId);assert.equal(result.admitted,false);assert.equal(calls,6);
});

test("novel seed is retained as inert discovery, and invalid or incomplete detail is not a full proposal",()=>{
 const {roleId,taskKind,supportsRole,reason,difference,...detail}=novel;const seed={roleId,taskKind,supportsRole,reason,difference};
 const record=novelSeedRecord(7,parseNovelSeed(JSON.stringify(seed)));assert.equal(record.status,"inert-seed-awaiting-detail");assert.equal(record.executed,false);assert.equal(record.admitted,false);assert.deepEqual(record.requestedPermissions,[]);
 assert.throws(()=>parseNovelSeed(JSON.stringify({...seed,roleId:"resource-planner"})),/roleId:duplicate/);
 assert.throws(()=>parseNovelDetail(JSON.stringify({...detail,check:"x"})),/check:length-3-to-75/);
 assert.throws(()=>parseNovelRole(JSON.stringify(seed)),/missing/);
 assert.equal(novelRoleProposal(7,{...record.role,...parseNovelDetail(JSON.stringify(detail))}).dedupeKey,record.dedupeKey);
});
test("a refused proposal is a recorded outcome; a broken run still fails",async()=>{
  assert.deepEqual(await proposalOutcome(async()=>1),{valid:true,value:1});
  assert.deepEqual(await proposalOutcome(async()=>{throw new CatalogueProposalError("repair-exhausted:example:plain-text-required");}),{valid:false,issue:"repair-exhausted:example:plain-text-required"});
  assert.deepEqual(await proposalOutcome(async()=>{throw new OllamaOutputError("incomplete-response");}),{valid:false,issue:"incomplete-response"});
  for(const message of ["fetch failed","Ollama HTTP 500","local model digest does not match approved model"])
    await assert.rejects(proposalOutcome(async()=>{throw new Error(message);}),new RegExp(message));
});
