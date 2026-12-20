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

