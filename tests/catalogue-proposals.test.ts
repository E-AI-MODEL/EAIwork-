import {test} from "node:test";
import assert from "node:assert/strict";
import {nextCatalogueAssignment,parseCatalogueSpecification} from "../packages/operations/src/catalogue-proposals.ts";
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
  assert.throws(()=>parseCatalogueSpecification(JSON.stringify({...sample,commands:["run"]})),/shape/);
  assert.throws(()=>parseCatalogueSpecification(JSON.stringify({...sample,example:"<script>"})),/shape/);
  assert.throws(()=>parseCatalogueSpecification(JSON.stringify({...sample,example:"a".repeat(300)})),/shape/);
});
