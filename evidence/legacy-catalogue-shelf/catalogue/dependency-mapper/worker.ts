// Generated from a reviewed EAIwork recipe. No imports or side effects.
const bad=():never=>{throw new TypeError('invalid catalogue input');};
function row(x:unknown,keys:string[]):Record<string,any>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))bad();return x as Record<string,any>;}
function identifier(x:unknown):string{if(typeof x!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/.test(x))bad();return x as string;}
export function run(input:unknown){
  const tasks=row(input,["tasks"]).tasks; if(!Array.isArray(tasks)||tasks.length>100) bad();
  const pending=new Map<string,string[]>();
  for(const entry of tasks){const t=row(entry,["id","dependsOn"]);const k=identifier(t.id);if(pending.has(k)||!Array.isArray(t.dependsOn)||t.dependsOn.length>100)bad();const d=t.dependsOn.map(identifier);if(new Set(d).size!==d.length)bad();pending.set(k,d);}
  for(const deps of pending.values())if(deps.some(d=>!pending.has(d)))bad();
  const order:string[]=[];const done=new Set<string>();while(pending.size){const k=[...pending.keys()].sort().find(k=>pending.get(k)!.every(d=>done.has(d)));if(k===undefined)break;done.add(k);order.push(k);pending.delete(k);}return {order,blocked:[...pending.keys()].sort()};
}
