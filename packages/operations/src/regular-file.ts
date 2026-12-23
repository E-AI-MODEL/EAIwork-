import {constants} from "node:fs";
import {open} from "node:fs/promises";
/** Check and read the same open file. Links are not followed, so a swapped path cannot slip in between. Null when absent. */
export async function readRegular(path:string,max:number):Promise<string|null>{
  let file;try{file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}catch(e){if((e as {code?:string}).code==="ENOENT")return null;throw e;}
  try{
    const info=await file.stat();
    if(!info.isFile()||info.size>max)throw new Error("unexpected file");
    return await file.readFile("utf8");
  }finally{await file.close();}
}
