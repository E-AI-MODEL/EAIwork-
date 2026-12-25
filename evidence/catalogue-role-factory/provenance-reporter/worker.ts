// Generated from a reviewed EAIwork recipe. No imports or side effects.
const bad=():never=>{throw new TypeError('invalid catalogue input');};
function row(x:unknown,keys:string[]):Record<string,any>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))bad();return x as Record<string,any>;}
function identifier(x:unknown):string{if(typeof x!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/.test(x))bad();return x as string;}
export function run(input:unknown){
  const r=row(input,["required","receipts"]);if(!Array.isArray(r.required)||!Array.isArray(r.receipts)||r.required.length>20||r.receipts.length>20)bad();const required=r.required.map(identifier);if(new Set(required).size!==required.length)bad();const seen=new Set<string>();
  for(const entry of r.receipts){const x=row(entry,["role","sourceSha256","inputSha256","outputSha256"]),k=identifier(x.role);if(seen.has(k)||!required.includes(k)||[x.sourceSha256,x.inputSha256,x.outputSha256].some(v=>typeof v!=="string"||! /^[0-9a-f]{64}$/.test(v)))bad();seen.add(k);}const missing=required.filter(k=>!seen.has(k));return {complete:missing.length===0,missing,recorded:required.filter(k=>seen.has(k))};
}
