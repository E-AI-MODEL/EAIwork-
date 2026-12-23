// Generated from a reviewed EAIwork recipe. No imports or side effects.
const bad=():never=>{throw new TypeError('invalid catalogue input');};
function row(x:unknown,keys:string[]):Record<string,any>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))bad();return x as Record<string,any>;}
function identifier(x:unknown):string{if(typeof x!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/.test(x))bad();return x as string;}
export function run(input:unknown){
  const r=row(input,["required","delivered"]);const check=(x:unknown)=>{if(!Array.isArray(x)||x.length>100)bad();const ids=x.map(identifier);if(ids.length!==new Set(ids).size)bad();return ids;};const required=check(r.required),delivered=check(r.delivered);
  const actual=new Set(delivered),wanted=new Set(required);const missing=required.filter(x=>!actual.has(x));const extra=delivered.filter(x=>!wanted.has(x));return {matches:missing.length===0&&extra.length===0,missing,extra};
}
