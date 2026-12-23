// Generated from a reviewed EAIwork recipe. No imports or side effects.
const bad=():never=>{throw new TypeError('invalid catalogue input');};
function row(x:unknown,keys:string[]):Record<string,any>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))bad();return x as Record<string,any>;}
function identifier(x:unknown):string{if(typeof x!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/.test(x))bad();return x as string;}
export function run(input:unknown){
  const values=row(input,["sourceIds"]).sourceIds;if(!Array.isArray(values)||values.length>200)bad();
  const seen=new Set<string>(),duplicates=new Set<string>();for(const i of values){const k=identifier(i);if(seen.has(k))duplicates.add(k);seen.add(k);}return {unique:[...seen],duplicates:[...duplicates]};
}
