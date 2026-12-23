/**
 * Starts that were refused, kept next to the operations journal.
 * A refused event never changes state, so it does not belong in the journal
 * itself. Without a record nobody can later tell a refusal from silence.
 * Each line names the last accepted journal line, so the order stays visible.
 * This is a local hash chain, NOT a separately witnessed audit log. It holds
 * the reason and the task, never the plan, the input or a worker's output.
 */
import {appendFileSync,chmodSync,existsSync,readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import type {OpsActor} from "./registry.ts";

export type RefusedAttempt="task.started"|"task.lease.claim"|"mission.automation.start";
export interface RefusedStart {
  id:string;at:string;actor:OpsActor;
  event:{type:"start.refused";attempted:RefusedAttempt;missionId:string|null;taskId:string|null;reason:string};
  /** The last journal line that was accepted before this refusal. */
  after:{seq:number;hash:string};
}
interface Line {seq:number;prev:string;hash:string;payload:RefusedStart}
export interface RefusalStatus {ok:boolean;entries:number;full:boolean;reason?:string}

/** A client that keeps asking may not fill the disk. */
export const MAX_REFUSALS=10_000;
const ZERO="0".repeat(64);
const digest=(prev:string,payload:RefusedStart)=>
  createHash("sha256").update(prev+JSON.stringify(payload)).digest("hex");
const ATTEMPTS:ReadonlySet<string>=new Set(["task.started","task.lease.claim","mission.automation.start"]);
export const isStart=(type:unknown):type is RefusedAttempt=>typeof type==="string"&&ATTEMPTS.has(type);
/** Only an identifier is copied from a refused event. Anything else can be arbitrary text. */
export const refusedId=(value:unknown):string|null=>
  typeof value==="string"&&/^[a-z][a-z0-9-]{2,63}$/.test(value)?value:null;

export class RefusalLog {
  private readonly file:string;
  private lines:Line[]=[];
  private problem:string|undefined;
  private written="";
  constructor(file:string){
    this.file=file;
    try{
      this.written=existsSync(file)?readFileSync(file,"utf8"):"";
      this.lines=this.parse(this.written);
    }catch(e){
      // The journal stays usable. A damaged record is reported and never extended.
      this.problem=(e as Error).message;
    }
  }
  private parse(raw:string):Line[]{
    if(!raw)return [];
    if(!raw.endsWith("\n"))throw new Error("incomplete last line; manual review required");
    const lines:Line[]=[];
    let prev=ZERO;
    for(const [i,text] of raw.slice(0,-1).split("\n").entries()){
      let line:Line;
      try{line=JSON.parse(text)}catch{throw new Error("unreadable line "+(i+1))}
      if(line?.seq!==i+1||line.prev!==prev||line.hash!==digest(prev,line.payload))
        throw new Error("invalid chain at "+(i+1));
      prev=line.hash;
      lines.push(line);
    }
    return lines;
  }
  private unchanged():boolean{
    return (existsSync(this.file)?readFileSync(this.file,"utf8"):"")===this.written;
  }
  /** Never throws: a failed record may not turn a refusal into something else. */
  record(entry:RefusedStart):boolean{
    if(this.problem||this.lines.length>=MAX_REFUSALS)return false;
    try{
      if(!this.unchanged()){this.problem="changed outside writer";return false}
      const prev=this.lines.at(-1)?.hash??ZERO;
      const line={seq:this.lines.length+1,prev,hash:digest(prev,entry),payload:entry};
      const text=JSON.stringify(line)+"\n";
      appendFileSync(this.file,text,{encoding:"utf8",mode:0o600,flush:true});
      chmodSync(this.file,0o600);
      this.lines.push(line);
      this.written+=text;
      return true;
    }catch(e){
      this.problem="write failed: "+(e as Error).message;
      return false;
    }
  }
  status():RefusalStatus{
    if(!this.problem){
      try{if(!this.unchanged())this.problem="changed outside writer"}
      catch(e){this.problem=(e as Error).message}
    }
    return {ok:!this.problem,entries:this.lines.length,full:this.lines.length>=MAX_REFUSALS,
      ...(this.problem?{reason:this.problem}:{})};
  }
  list(missionId?:string):RefusedStart[]{
    return structuredClone(this.lines.map(l=>l.payload)
      .filter(p=>missionId===undefined||p.event.missionId===missionId));
  }
}
