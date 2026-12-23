// Generated from a reviewed EAIwork recipe. No imports or side effects.
const bad=():never=>{throw new TypeError('invalid catalogue input');};
function row(x:unknown,keys:string[]):Record<string,any>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))bad();return x as Record<string,any>;}
function identifier(x:unknown):string{if(typeof x!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/.test(x))bad();return x as string;}
export function run(input:unknown){
  const r=row(input,["budget","tasks"]);if(!Number.isSafeInteger(r.budget)||r.budget<0||r.budget>100000||!Array.isArray(r.tasks)||r.tasks.length>100)bad();
  const tasks=r.tasks.map((x:unknown)=>{const a=row(x,["id","cost","priority"]);const k=identifier(a.id);if(!Number.isSafeInteger(a.cost)||a.cost<1||a.cost>100000||!Number.isSafeInteger(a.priority)||a.priority<0||a.priority>100)bad();return {id:k,cost:a.cost,priority:a.priority};});if(new Set(tasks.map((x:any)=>x.id)).size!==tasks.length)bad();
  tasks.sort((a:any,b:any)=>b.priority-a.priority||(a.id<b.id?-1:a.id>b.id?1:0));const selected:string[]=[],deferred:string[]=[];let remaining=r.budget;for(const t of tasks){if(t.cost<=remaining){selected.push(t.id);remaining-=t.cost;}else deferred.push(t.id);}return {selected,deferred,remaining};
}
