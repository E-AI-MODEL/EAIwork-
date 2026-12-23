// Generated from a reviewed EAIwork recipe. No imports or side effects.
const bad=():never=>{throw new TypeError('invalid catalogue input');};
function row(x:unknown,keys:string[]):Record<string,any>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))bad();return x as Record<string,any>;}
function identifier(x:unknown):string{if(typeof x!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/.test(x))bad();return x as string;}
export function run(input:unknown){
  const a=row(input,["actions"]).actions;if(!Array.isArray(a)||a.length>100)bad();const seen=new Set<string>(),localCandidates:string[]=[],needsDecision:string[]=[],blocked:string[]=[];
  for(const entry of a){const r=row(entry,["id","effect","approved"]);const k=identifier(r.id);if(seen.has(k)||!["local","external","destructive"].includes(r.effect)||typeof r.approved!=="boolean")bad();seen.add(k);if(r.effect==="destructive"||r.effect==="external"&&!r.approved)blocked.push(k);else if(r.effect==="external")needsDecision.push(k);else localCandidates.push(k);}return {localCandidates,needsDecision,blocked};
}
