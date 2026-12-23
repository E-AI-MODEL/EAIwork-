// Generated from a reviewed EAIwork recipe. No imports or side effects.
const bad=():never=>{throw new TypeError('invalid catalogue input');};
function row(x:unknown,keys:string[]):Record<string,any>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))bad();return x as Record<string,any>;}
function identifier(x:unknown):string{if(typeof x!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/.test(x))bad();return x as string;}
export function run(input:unknown){
  const values=row(input,["values"]).values;if(!Array.isArray(values)||values.length>1000||[...values].some(v=>typeof v!=="number"||!Number.isFinite(v)||Math.abs(v)>1e9))bad();
  if(!values.length)return {count:0,minimum:null,maximum:null,mean:null};
  return {count:values.length,minimum:Math.min(...values),maximum:Math.max(...values),mean:values.reduce((a,b)=>a+b,0)/values.length};
}
