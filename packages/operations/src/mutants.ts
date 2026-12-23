/** Small deliberate faults. Cases that do not notice them prove little about the code they accept. */

/** Blank out strings, templates, comments and regular expressions at equal length, so only code is changed. */
export function maskText(source:string):string{
  const out=[...source.split("")];
  const blank=(from:number,to:number)=>{for(let i=from;i<to;i++)if(out[i]!=="\n")out[i]=" ";};
  let i=0,last="";
  while(i<source.length){
    const c=source[i],start=i;
    if(c==="/"&&source[i+1]==="/"){while(i<source.length&&source[i]!=="\n")i++;blank(start,i);continue;}
    if(c==="/"&&source[i+1]==="*"){const end=source.indexOf("*/",i+2);i=end<0?source.length:end+2;blank(start,i);continue;}
    const regex=c==="/"&&(last===""||/[(,=:[!&|?{};+\-*%<>]/.test(last)||/\breturn\s*$/.test(source.slice(0,i)));
    if(c==='"'||c==="'"||c==="`"||regex){
      let set=false;i++;
      while(i<source.length&&(source[i]!==c||set)){if(source[i]==="\\")i++;else if(regex&&source[i]==="[")set=true;else if(regex&&source[i]==="]")set=false;i++;}
      i++;blank(start,Math.min(i,source.length));last='"';continue;
    }
    if(!/\s/.test(c))last=c;
    i++;
  }
  return out.join("");
}
const RULES:[RegExp,(found:string)=>string][]=[
  [/===|!==/g,f=>f==="==="?"!==":"==="],
  [/(?<![<>=])<=?(?![<=])/g,f=>f==="<"?"<=":"<"],
  [/(?<![=<>])>=?(?![>=])/g,f=>f===">"?">=":">"],
  [/&&|\|\|/g,f=>f==="&&"?"||":"&&"],
  [/(?<!\+)\+(?!\+)/g,()=>"-"],
  [/(?<!-)-(?!-)/g,()=>"+"],
  [/(?<![*/])\*(?![*/])/g,()=>"+"],
  [/(?<![*/])\/(?![*/])/g,()=>"*"],
  [/%/g,()=>"*"],
  [/\btrue\b|\bfalse\b/g,f=>f==="true"?"false":"true"],
  [/\bMath\.(?:max|min)\b/g,f=>f.endsWith("max")?"Math.min":"Math.max"],
  [/\bMath\.(?:floor|trunc|round)\b/g,()=>"Math.ceil"],
  [/(?<![\w.$])\d+(?![\w.])/g,f=>String(Number(f)+1)],
  // Short code often calculates with list methods instead of operators, so those need faults as well.
  [/!(?!=)/g,()=>""],
  [/\.(?:filter|map)\s*\(/g,f=>f.startsWith(".filter")?".map(":".filter("],
  [/\.(?:some|every)\s*\(/g,f=>f.startsWith(".some")?".every(":".some("],
  [/\.sort\s*\(/g,()=>".slice("],
  [/\.push\s*\(/g,()=>".unshift("],
  [/\bnew\s+Set\s*\(/g,()=>"Array.from("],
  [/\bif\s*\(/g,()=>"if (true || "],
  [/\bif\s*\(/g,()=>"if (false && "],
];
/** Same source, same mutants. A long worker is sampled evenly rather than only at its start. */
export function mutants(source:string,max=24):string[]{
  const masked=maskText(source),all:{at:number;code:string}[]=[];
  for(const [pattern,change] of RULES)for(const m of masked.matchAll(pattern))
    all.push({at:m.index,code:source.slice(0,m.index)+change(m[0])+source.slice(m.index+m[0].length)});
  const unique=[...new Map(all.sort((a,b)=>a.at-b.at).map(x=>[x.code,x])).values()].map(x=>x.code);
  return unique.length<=max?unique:Array.from({length:max},(_,i)=>unique[Math.floor(i*unique.length/max)]);
}
