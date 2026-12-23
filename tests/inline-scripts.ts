/** Inline scripts of our own pages, in any letter case, for syntax checks. Not a sanitizer. */
export function inlineScripts(html:string):string[]{
  const lower=html.toLowerCase(),found:string[]=[];
  for(let at=lower.indexOf("<script");at>=0;at=lower.indexOf("<script",at)){
    const start=lower.indexOf(">",at)+1,end=lower.indexOf("</script",start);
    if(!start||end<0)throw new Error("unclosed script element");
    found.push(html.slice(start,end));at=end;
  }
  return found;
}
