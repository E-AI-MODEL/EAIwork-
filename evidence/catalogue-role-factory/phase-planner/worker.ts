// Generated from a reviewed EAIwork recipe. No imports or side effects.
const bad=():never=>{throw new TypeError('invalid catalogue input');};
function row(x:unknown,keys:string[]):Record<string,any>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))bad();return x as Record<string,any>;}
function identifier(x:unknown):string{if(typeof x!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/.test(x))bad();return x as string;}
export function run(input:unknown){
  const a=row(input,["tasks"]).tasks;if(!Array.isArray(a)||a.length>100)bad();const graph=new Map<string,string[]>();
  for(const entry of a){const r=row(entry,["id","dependsOn"]),k=identifier(r.id);if(graph.has(k)||!Array.isArray(r.dependsOn)||r.dependsOn.length>100)bad();const deps=r.dependsOn.map(identifier);if(new Set(deps).size!==deps.length)bad();graph.set(k,deps);}for(const deps of graph.values())if(deps.some(d=>!graph.has(d)))bad();
  const phases:string[][]=[],done=new Set<string>(),pending=new Set(graph.keys());while(pending.size){const phase=[...pending].filter(k=>graph.get(k)!.every(d=>done.has(d))).sort();if(!phase.length)break;phases.push(phase);for(const k of phase){done.add(k);pending.delete(k);}}return {phases,blocked:[...pending].sort()};
}
