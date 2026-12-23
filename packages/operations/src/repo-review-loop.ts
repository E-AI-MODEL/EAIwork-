import {setTimeout as delay} from "node:timers/promises";

/** Run one round at a time; never start a second round while the first is running. */
export async function reviewLoop(
  minutes:number,run:()=>Promise<void>,signal:AbortSignal,
  wait:(milliseconds:number,signal:AbortSignal)=>Promise<void> =
    (milliseconds,signal)=>delay(milliseconds,undefined,{signal}),
) {
  if(!Number.isSafeInteger(minutes)||minutes<5||minutes>1440)
    throw new Error("review interval must be between 5 and 1440 minutes");
  while(!signal.aborted){
    await run();
    if(signal.aborted)return;
    try{await wait(minutes*60000,signal)}
    catch(e){if(signal.aborted)return;throw e}
  }
}
