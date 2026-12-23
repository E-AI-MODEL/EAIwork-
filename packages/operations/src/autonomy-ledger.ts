/**
 * What happened to autonomously built workers. Append-only and hash-chained.
 * Status is replayed from these events and never written down. The ledger is not signed into a
 * separate witness: whoever can push to its branch can replace it as a whole.
 */
import {canonical,sha256} from "./build-contract.ts";

export type Subject={contractSha256:string;casesSha256:string;sourceSha256:string};
export type LedgerEvent=
  | {type:"worker.admitted";role:string;subject:Subject;run:string}
  | {type:"worker.repaired";role:string;subject:Subject;run:string}
  | {type:"worker.failed";role:string;sourceSha256:string;reason:string}
  | {type:"repair.failed";role:string;reason:string;run:string}
  /** Only a person can lift a stop. */
  | {type:"decision.resume";target:string;person:string};
export type Line={seq:number;prev:string;hash:string;at:string;event:LedgerEvent};
export type WorkerState={status:"active"|"off"|"stopped";subject:Subject;failedRepairs:number};
export type LedgerState={workers:Record<string,WorkerState>;admittedOn:Record<string,number>;resumedPromotionAt:string|null;head:string;entries:number};

export const MAX_REPAIRS=3;
const ZERO="0".repeat(64),slug=/^[a-z][a-z0-9-]{2,59}$/,hex=/^[a-f0-9]{64}$/,stamp=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const fields:Record<LedgerEvent["type"],string>={"worker.admitted":"role,run,subject,type","worker.repaired":"role,run,subject,type",
  "worker.failed":"reason,role,sourceSha256,type","repair.failed":"reason,role,run,type","decision.resume":"person,target,type"};
const digest=(prev:string,at:string,event:LedgerEvent)=>sha256(prev+canonical({at,event}));
const empty=():LedgerState=>({workers:{},admittedOn:{},resumedPromotionAt:null,head:ZERO,entries:0});

function apply(state:LedgerState,at:string,e:LedgerEvent):void{
  const bad=(why:string):never=>{throw new Error("ledger rule: "+why)};
  if(!e||!Object.hasOwn(fields,e.type)||Object.keys(e).sort().join()!==fields[e.type])bad("unknown event");
  if("reason" in e&&(typeof e.reason!=="string"||!e.reason||e.reason.length>200))bad("reason");
  if("run" in e&&!/^[0-9]{1,20}$/.test(e.run))bad("run");
  if("subject" in e&&(Object.keys(e.subject).sort().join()!=="casesSha256,contractSha256,sourceSha256"||Object.values(e.subject).some(h=>!hex.test(h))))bad("subject");
  if(e.type==="decision.resume"){
    if(!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(e.person))bad("person");
    if(e.target==="promotion"){state.resumedPromotionAt=at;return;}
    const w=state.workers[e.target];if(!w||w.status!=="stopped")bad("nothing to resume");
    w.status="off";w.failedRepairs=0;return;
  }
  if(!slug.test(e.role))bad("role");
  const w=Object.hasOwn(state.workers,e.role)?state.workers[e.role]:undefined;
  switch(e.type){
    case "worker.admitted":{
      if(w)bad("role already known");
      const day=at.slice(0,10);state.admittedOn[day]=(state.admittedOn[day]??0)+1;
      state.workers[e.role]={status:"active",subject:e.subject,failedRepairs:0};return;
    }
    case "worker.failed":
      if(!w||w.status!=="active"||w.subject.sourceSha256!==e.sourceSha256)bad("no such active worker");
      w!.status="off";w!.failedRepairs=0;return;
    case "worker.repaired":
      if(!w||w.status!=="off")bad("nothing to repair");
      // A repair keeps the promise. Another contract is another worker.
      if(w!.subject.contractSha256!==e.subject.contractSha256)bad("contract changed");
      state.workers[e.role]={status:"active",subject:e.subject,failedRepairs:0};return;
    case "repair.failed":
      if(!w||w.status!=="off")bad("nothing to repair");
      if(++w!.failedRepairs>=MAX_REPAIRS)w!.status="stopped";return;
  }
}
export function readLedger(text:string):LedgerState{
  const state=empty();if(!text)return state;
  if(!text.endsWith("\n"))throw new Error("ledger: incomplete last line");
  let last="";
  for(const [i,raw] of text.slice(0,-1).split("\n").entries()){
    let l:Line;try{l=JSON.parse(raw);}catch{throw new Error("ledger: unreadable line "+(i+1));}
    if(!l||Object.keys(l).sort().join()!=="at,event,hash,prev,seq"||l.seq!==i+1||l.prev!==state.head||!stamp.test(l.at)||l.at<last||l.hash!==digest(l.prev,l.at,l.event))
      throw new Error("ledger: broken chain at "+(i+1));
    apply(state,l.at,l.event);state.head=l.hash;state.entries=l.seq;last=l.at;
  }
  return state;
}
/** Returns the longer text, or throws when the rules do not allow the event. */
export function appendLedger(text:string,event:LedgerEvent,at:string):string{
  const state=readLedger(text),next=text+JSON.stringify({seq:state.entries+1,prev:state.head,hash:digest(state.head,at,event),at,event})+"\n";
  readLedger(next);return next;
}
