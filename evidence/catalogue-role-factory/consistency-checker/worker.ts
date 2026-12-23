// Generated from a reviewed EAIwork recipe. No imports or side effects.
const bad=():never=>{throw new TypeError('invalid catalogue input');};
function row(x:unknown,keys:string[]):Record<string,any>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))bad();return x as Record<string,any>;}
function identifier(x:unknown):string{if(typeof x!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/.test(x))bad();return x as string;}
export function run(input:unknown){
  const r=row(input,["records"]);if(!Array.isArray(r.records)||r.records.length>100)bad();const values=new Map<string,Map<string,Set<string>>>();
  for(const entry of r.records){const a=row(entry,["key","value","source"]);const k=identifier(a.key),s=identifier(a.source);if(typeof a.value!=="string"||a.value.length>500)bad();const v=values.get(k)??new Map<string,Set<string>>();const sources=v.get(a.value)??new Set<string>();sources.add(s);v.set(a.value,sources);values.set(k,v);}
  const conflicts=[];for(const [key,v] of [...values].sort(([a],[b])=>a<b?-1:a>b?1:0)){if(v.size>1)conflicts.push({key,values:[...v.keys()].sort(),sources:[...new Set([...v.values()].flatMap(x=>[...x]))].sort()});}return {conflicts};
}
