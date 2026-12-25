/**
 * Does the factory still work? Three failed rounds in a row, or no round at all for hours, is worth a person's attention.
 * This only looks and reports. It repairs nothing, restarts nothing and never changes a result.
 */
import {createHash} from "node:crypto";

export type Round={id:number;created_at:string;status:string;conclusion:string|null};
export type Failure={job:string;step:string;tests:string[]};
export type Health={state:"healthy"|"waiting"|"failing"|"silent";streak:number;since:string|null;latest:number|null};
export const ALARM_AFTER=3,SILENT_HOURS=4,ALARM_TITLE="The autonomous builder needs attention";

/** `rounds`: scheduled and started rounds on main. `own`: the round that is asking, judged by its finished jobs. */
export function assess(rounds:Round[],now:number,own?:{id:number;failed:boolean}):Health{
  const sorted=[...rounds].sort((a,b)=>b.id-a.id);
  if(!sorted.length||now-Date.parse(sorted[0].created_at)>SILENT_HOURS*3_600_000)
    return {state:"silent",streak:0,since:sorted[0]?.created_at??null,latest:sorted[0]?.id??null};
  // A cancelled round says nothing about the factory. An unfinished one only counts when it reports about itself.
  const known=sorted.flatMap(r=>r.id===own?.id?[{...r,ok:!own.failed}]:r.status==="completed"&&r.conclusion!=="cancelled"&&r.conclusion!=="skipped"?[{...r,ok:r.conclusion==="success"}]:[]);
  const good=known.findIndex(r=>r.ok),streak=good<0?known.length:good;
  if(!known.length)return {state:"waiting",streak:0,since:null,latest:null};
  return {state:!streak?"healthy":streak>=ALARM_AFTER?"failing":"waiting",streak,since:streak?known[streak-1].created_at:null,latest:known[0].id};
}
/** Log text is data. Only names of failed tests are kept, as short plain text. */
export const failedTests=(log:string)=>[...new Set([...log.matchAll(/^(?:\S+Z )?not ok \d+ - (.+)$/gm)].map(m=>m[1].replace(/[^\p{L}\p{N} .,:;()/_'+-]/gu," ").replace(/\s+/g," ").trim().slice(0,160)))].slice(0,10);

export function report(h:Health,failures:Failure[],repo:string){
  const lines=h.state==="silent"?["No round has started since "+(h.since??"the beginning")+". Rounds normally follow each other every hour."]
    :failures.length?failures.flatMap(f=>["Job "+f.job+", step "+f.step,...f.tests.map(t=>"  failed test: "+t)]):["The round failed before any job could report a cause."];
  const cause=createHash("sha256").update(h.state==="silent"?"silent":lines.join("\n")).digest("hex").slice(0,16);
  const body=["<!-- cause:"+cause+" -->",h.state==="silent"?"The autonomous builder has stopped starting rounds.":"**"+h.streak+" rounds in a row failed**, the first one at "+h.since+".","",
    "```text",...lines.map(l=>l.replaceAll("`","'")),"```","",
    ...(h.latest?["Latest round: https://github.com/"+repo+"/actions/runs/"+h.latest,""]:[]),
    "This is a report, not a diagnosis or a repair. Nothing was changed. The report is updated while the problem lasts and closes itself after a round that succeeds."].join("\n");
  return {cause,body};
}
export type Step={do:"open"|"update"|"comment"|"close";text:string};
/** One report at a time. Only a new cause sends another message; the hourly count changes quietly. */
export function steps(h:Health,open:{body:string|null}|null,r:{cause:string;body:string}):Step[]{
  if(h.state==="healthy")return open?[{do:"comment",text:"Round "+h.latest+" succeeded. The factory works again."},{do:"close",text:""}]:[];
  if(h.state==="waiting")return [];
  if(!open)return [{do:"open",text:r.body}];
  const same=open.body?.startsWith("<!-- cause:"+r.cause+" -->");
  return [{do:"update",text:r.body},...(same?[]:[{do:"comment" as const,text:"The cause changed. See the updated report above."}])];
}
