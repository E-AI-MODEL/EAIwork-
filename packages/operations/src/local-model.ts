/** One pinned model on loopback. No other host, no tools and no repository data. */
import {ollamaChat,OllamaOutputError} from "../../gateway/src/ollama-chat.ts";
import type {Author} from "./autonomous-builder.ts";

const host="http://127.0.0.1:11434";
export const LOCAL_MODELS={
  drafter:{name:"qwen2.5-coder:7b",digest:"dae161e27b0e90dd1856c8bb3209201fd6736d8eb66298e75ed87571486f4364"},
  writer:{name:"qwen2.5-coder:7b",digest:"dae161e27b0e90dd1856c8bb3209201fd6736d8eb66298e75ed87571486f4364"},
  // Another model family, so that one shared blind spot is less likely. Smaller models failed here: see proposal 0004.
  tester:{name:"gemma3:12b",digest:"b92b218582c521ba287f38f1d6057dcd3c6cbff036f13cac97b5d861f5e58ec3"},
} as const;

export async function localAuthor(pin:{name:string;digest:string},round=1):Promise<Author>{
  const response=await fetch(host+"/api/tags",{redirect:"error",signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw new Error("local model inventory unavailable");
  const {models}=await response.json() as {models?:{name:string;digest:string}[]};
  const digest=String(models?.find(m=>m.name===pin.name)?.digest??"").replace(/^sha256:/,"");
  if(!/^[a-f0-9]{64}$/.test(pin.digest)||digest!==pin.digest)
    throw new Error("local model does not match its pin: "+pin.name);
  return {name:pin.name,digest,ask:async({system,user,attempt,format})=>{
    try{
      return await ollamaChat({host,model:pin.name,signal:AbortSignal.timeout(900_000),maxResponseBytes:65536,operation:"code",attempt},
        // The first try is repeatable; a retry with the same settings would mostly repeat the mistake.
        // The round is part of the seed, so another night tries something else for the same contract.
        {model:pin.name,stream:false,format:format??"json",options:{temperature:attempt===1?0:0.4,seed:round*10+attempt,num_predict:1800,num_ctx:8192},
          messages:[{role:"system",content:system},{role:"user",content:user}]},s=>s);
    }catch(e){
      // Unusable output is an attempt that failed. Transport and HTTP errors still stop the run.
      if(e instanceof OllamaOutputError)return "";
      throw e;
    }
  }};
}
