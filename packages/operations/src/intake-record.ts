export const CI_SOURCE_CANDIDATE={id:"ci-job-brief",version:"1.0.0",suite:"ci-job-brief-fixtures-v1",passed:5} as const;
export type CiSourceReceipt=typeof CI_SOURCE_CANDIDATE & {sourceSha256:string};
export function validJobIds(v:unknown):v is number[]{
  return Array.isArray(v)&&v.length>=1&&v.length<=100&&
    [...v].every(id=>Number.isSafeInteger(id)&&id>0)&&new Set(v).size===v.length;
}
export function validCiSourceReceipt(v:unknown):v is CiSourceReceipt{
  if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).length!==5)return false;
  const r=v as CiSourceReceipt;
  return r.id===CI_SOURCE_CANDIDATE.id&&r.version===CI_SOURCE_CANDIDATE.version&&
    r.suite===CI_SOURCE_CANDIDATE.suite&&r.passed===CI_SOURCE_CANDIDATE.passed&&
    typeof r.sourceSha256==="string"&&/^[a-f0-9]{64}$/.test(r.sourceSha256);
}

export const CI_TRIAGE_VERSION="1.0.0" as const;

export type RepoIntakeFinding = {
  repository: string;
  workflow: string;
  runId: number;
  commit: string;
  kind: "ci-report";
};

export const validRepository = (v: unknown): v is string =>
  typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(v) && !/\/\.\.?$/.test(v);
export const validWorkflow = (v: unknown): v is string =>
  typeof v === "string" && /^[a-z0-9][a-z0-9_-]{0,62}\.ya?ml$/i.test(v);

export function intakeFindingValid(value: unknown): value is RepoIntakeFinding {
  if(!value||typeof value!=="object"||Array.isArray(value))return false;
  const f=value as RepoIntakeFinding;
  return Object.keys(f).length===5&&validRepository(f.repository)&&validWorkflow(f.workflow)&&
    Number.isSafeInteger(f.runId)&&f.runId>0&&typeof f.commit==="string"&&/^[a-f0-9]{40}$/.test(f.commit)&&f.kind==="ci-report";
}

