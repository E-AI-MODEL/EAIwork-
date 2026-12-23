// Generated from a reviewed EAIwork recipe. No imports or side effects.
const bad=():never=>{throw new TypeError('invalid catalogue input');};
function row(x:unknown,keys:string[]):Record<string,any>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))bad();return x as Record<string,any>;}
function identifier(x:unknown):string{if(typeof x!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/.test(x))bad();return x as string;}
export function run(input:unknown){
  const a=row(input,["roles"]).roles;if(!Array.isArray(a)||a.length>20)bad();const seen=new Set<string>();const roles=[];
  for(const entry of a){const r=row(entry,["id","dependsOn"]),k=identifier(r.id);if(k.length>65||k.includes(":")||seen.has(k)||!Array.isArray(r.dependsOn)||r.dependsOn.length>20)bad();seen.add(k);const d=r.dependsOn.map(identifier);if(new Set(d).size!==d.length)bad();roles.push({id:k,dependsOn:d});}
  const tasks=[];for(const r of roles){if(r.dependsOn.some(d=>!seen.has(d)))bad();tasks.push({id:r.id+":build",dependsOn:r.dependsOn.map(d=>d+":review")},{id:r.id+":review",dependsOn:[r.id+":build"]});}return {tasks};
}
