import {test} from "node:test";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {verifyStore} from "../packages/operations/src/autonomy-round.ts";
test("every autonomously built worker on this branch is explained by its ledger, byte for byte",async()=>{
  const state=await verifyStore(fileURLToPath(new URL("..",import.meta.url)));
  assert.ok(Object.values(state.workers).every(w=>["active","off","stopped"].includes(w.status)));
});
