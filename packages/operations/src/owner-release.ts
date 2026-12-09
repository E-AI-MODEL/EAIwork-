/** Read-only release evidence for one operator-configured PR. No GitHub writes. */
import type { GitHubReader } from "./github-actions.ts";
import type { OpsState } from "./registry.ts";
import { blockingConstraints, missionProgress } from "./missions.ts";

type Role = "Dot" | "ChatGPT/Codex" | "Claude" | "Browsermodel";
type Receipt = { role: Role; commitSha: string; detail: string; sourceUrl: string };
export type OwnerReleaseConfig = {
  ownerActorId: string;
  repository: string;
  pullRequest: number;
  missionId?: string;
  deployEnvironment?: string;
  live?: { url: string; commitSha: string; sha256: string };
  budget?: { maxModelCalls: number; maxExtraCents: number };
  receipts?: Receipt[];
};

const sha = (s: unknown): s is string => typeof s === "string" && /^[a-f0-9]{40}$/i.test(s);
const int = (n: unknown, min: number, max = Number.MAX_SAFE_INTEGER): n is number =>
  Number.isSafeInteger(n) && Number(n) >= min && Number(n) <= max;
const repoPattern = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$/;
const missionPattern = /^[a-z][a-z0-9-]{2,63}$/;
const nonEmpty = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;
const roles: Role[] = ["Dot", "ChatGPT/Codex", "Claude", "Browsermodel"];
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const keys = (value: Record<string, unknown>, allowed: string[]) =>
  Object.keys(value).every(key => allowed.includes(key));
function safeLink(value: unknown, hosts: string[]) {
  if (!nonEmpty(value, 500)) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && hosts.includes(u.host) && !u.username && !u.password &&
      !u.search && !u.hash && u.pathname.startsWith("/");
  } catch { return false; }
}

export function parseOwnerReleaseConfig(value: unknown): OwnerReleaseConfig {
  if (!object(value) || !keys(value, ["ownerActorId", "repository", "pullRequest",
    "missionId", "deployEnvironment", "live", "budget", "receipts"]) ||
    !nonEmpty(value.ownerActorId, 120) || typeof value.repository !== "string" ||
    !repoPattern.test(value.repository) || !int(value.pullRequest, 1) ||
    (value.missionId !== undefined && (typeof value.missionId !== "string" || !missionPattern.test(value.missionId))) ||
    (value.deployEnvironment !== undefined && (typeof value.deployEnvironment !== "string" ||
      !/^[A-Za-z0-9_-]{1,80}$/.test(value.deployEnvironment))))
    throw new Error("invalid owner release configuration");
  if (value.live !== undefined && (!object(value.live) ||
    !keys(value.live, ["url", "commitSha", "sha256"]) ||
    !safeLink(value.live.url, ["eaimodel.nl", "www.eaimodel.nl"]) ||
    !sha(value.live.commitSha) || typeof value.live.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/i.test(value.live.sha256)))
    throw new Error("invalid owner live configuration");
  if (value.budget !== undefined && (!object(value.budget) ||
    !keys(value.budget, ["maxModelCalls", "maxExtraCents"]) ||
    !int(value.budget.maxModelCalls, 0, 1000) || !int(value.budget.maxExtraCents, 0, 10000000)))
    throw new Error("invalid owner budget configuration");
  if (value.receipts !== undefined && (!Array.isArray(value.receipts) || value.receipts.length > 30 ||
    !value.receipts.every(row => object(row) && keys(row, ["role", "commitSha", "detail", "sourceUrl"]) &&
      roles.includes(row.role as Role) && sha(row.commitSha) &&
      nonEmpty(row.detail, 400) && safeLink(row.sourceUrl, ["github.com", "claude.ai", "chatgpt.com"]))))
    throw new Error("invalid owner receipts");
  return structuredClone(value) as OwnerReleaseConfig;
}

const githubAccept = "application/vnd.github+json";
async function bytes(response: Response, max: number) {
  if (!response.ok || Number(response.headers.get("content-length") || 0) > max)
    throw new Error("source unavailable");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("source has no body");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new Error("source exceeds limit");
    }
    chunks.push(part.value);
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}
const statusText = (value: unknown) => nonEmpty(value, 140) ? value : null;
const knownState = (status: unknown) =>
  ["open", "closed", "queued", "requested", "waiting", "pending", "in_progress", "completed",
    "success", "failure", "cancelled", "timed_out", "skipped", "neutral", "action_required",
    "startup_failure", "stale", "APPROVED", "COMMENTED", "CHANGES_REQUESTED", "DISMISSED", "PENDING"]
    .includes(String(status)) ? String(status) : null;

export function projectOwnerMission(config: Pick<OwnerReleaseConfig, "missionId" | "ownerActorId">, ops?: OpsState) {
  const mission = config.missionId && ops?.missions[config.missionId];
  if (!mission || mission.createdBy !== config.ownerActorId) return null;
  return { id: mission.plan.id, title: mission.plan.title, revision: mission.revision, paused: mission.paused,
    progress: missionProgress(mission),
    // Do not infer a provider from task titles or model names.
    tasks: mission.plan.tasks.map(spec => {
      const task = mission.tasks[spec.id];
      return { title: spec.title, status: task.status,
        blockers: blockingConstraints(mission, spec.id).map(gate => gate.quote),
        workerId: task.run?.workerId ?? null, adapterId: task.run?.adapterId ?? null,
        outputHash: task.run?.outputHash ?? null, verification: task.run?.verification ?? "not-evaluated" };
    }),
  };
}

export async function inspectOwnerRelease(config: OwnerReleaseConfig, options: {
  github?: GitHubReader; live?: GitHubReader; token?: string; ops?: OpsState; journalVerified?: boolean;
  mission?: ReturnType<typeof projectOwnerMission>;
} = {}) {
  const repository = config.repository;
  const repoApi = "https://api.github.com/repos/" + repository;
  const repoWeb = "https://github.com/" + repository;
  const headers: Record<string, string> = {
    accept: githubAccept, "user-agent": "eaiwork-owner-release", "x-github-api-version": "2022-11-28",
  };
  if (options.token) headers.authorization = "Bearer " + options.token;
  const github = options.github ?? fetch;
  const request = async (path: string) => {
    const response = await github(repoApi + path, {
      method: "GET", headers: { ...headers }, redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    return JSON.parse(new TextDecoder().decode(await bytes(response, 1600000))) as any;
  };
  const expectedRepo = (name: unknown) => typeof name === "string" && name.toLowerCase() === repository.toLowerCase();
  const idPath = "/pulls/" + config.pullRequest;
  const pull = await request(idPath);
  if (!object(pull) || pull.number !== config.pullRequest || !expectedRepo((pull.base as any)?.repo?.full_name) ||
    !sha((pull.head as any)?.sha) || !["open", "closed"].includes(String(pull.state)) ||
    typeof pull.merged !== "boolean" || (pull.merged && !sha(pull.merge_commit_sha)))
    throw new Error("PR response does not match configured repository");
  const headSha = ((pull.head as any).sha as string).toLowerCase();
  const mergeSha = pull.merged ? (pull.merge_commit_sha as string).toLowerCase() : null;
  const observations: Record<string, unknown> = {
    schema: "eai-owner-release-v1", repository, observedAt: new Date().toISOString(),
    pull: {
      number: config.pullRequest, url: repoWeb + "/pull/" + config.pullRequest,
      title: statusText(pull.title), state: pull.state, draft: pull.draft === true, headSha,
      mergeSha, mergedAt: statusText(pull.merged_at), merged: pull.merged,
    },
    budget: config.budget ? { ...config.budget, measuredCalls: null, measuredExtraCents: null,
      status: "reported-limit-only" } : null,
    workers: roles.map(role => ({
      role, receipts: (config.receipts ?? []).filter(r => r.role === role)
        .map(r => ({ detail: r.detail, sourceUrl: r.sourceUrl, commitSha: r.commitSha,
          status: r.commitSha.toLowerCase() === headSha ? "owner-recorded-current" : "owner-recorded-other-commit" })),
    })),
    mission: options.mission ?? projectOwnerMission(config, options.journalVerified ? options.ops : undefined),
    publicationAllowedByThisView: false,
  };
  const runs = async (commit: string) => {
    try {
      const result = await request("/actions/runs?head_sha=" + commit + "&per_page=30");
      if (!object(result) || !Array.isArray(result.workflow_runs) || !int(result.total_count, 0))
        throw new Error("unknown workflow response");
      const items = result.workflow_runs.filter(row =>
        int(row?.id, 1) && expectedRepo(row?.repository?.full_name) && sha(row?.head_sha) &&
        row.head_sha.toLowerCase() === commit).map(row => ({
          id: row.id as number, attempt: int(row.run_attempt, 1) ? row.run_attempt : null,
          name: statusText(row.name), status: knownState(row.status), conclusion: knownState(row.conclusion),
          url: repoWeb + "/actions/runs/" + row.id, observedAt: statusText(row.updated_at),
          headSha: commit,
        }));
      return { status: "observed" as const, items, partial: result.total_count > result.workflow_runs.length };
    } catch { return { status: "source-unavailable" as const, items: [], partial: false }; }
  };
  const reviews = async () => {
    try {
      const data = await request(idPath + "/reviews?per_page=100");
      if (!Array.isArray(data)) throw new Error("unknown review response");
      return { status: "observed", partial: data.length >= 100,
        items: data.filter(row => int(row?.id, 1) && nonEmpty(row?.user?.login, 100)).map(row => ({
          by: row.user.login, state: knownState(row.state), submittedAt: statusText(row.submitted_at),
          scope: sha(row.commit_id) && row.commit_id.toLowerCase() === headSha ? "head" : "other-or-unknown",
          url: repoWeb + "/pull/" + config.pullRequest + "#pullrequestreview-" + row.id,
        })),
      };
    } catch { return { status: "source-unavailable", partial: false, items: [] }; }
  };
  const deployments = async () => {
    const environment = config.deployEnvironment;
    if (!mergeSha || !environment)
      return { status: "not-configured-or-not-merged", items: [], partial: false };
    try {
      const rows = await request("/deployments?sha=" + mergeSha +
        "&environment=" + encodeURIComponent(environment) + "&per_page=5");
      if (!Array.isArray(rows)) throw new Error("unknown deployment response");
      const scoped = rows.filter(row => int(row?.id, 1) && sha(row?.sha) &&
        row.sha.toLowerCase() === mergeSha && row.environment === environment);
      // The workflow may succeed with publication skipped. Read the actual
      // deployment's most recent status, not the workflow's conclusion.
      const items = await Promise.all(scoped.map(async deployment => {
        let state: string | null = null;
        let observedAt: string | null = null;
        try {
          const statuses = await request("/deployments/" + deployment.id + "/statuses?per_page=1");
          const latest = Array.isArray(statuses) ? statuses[0] : undefined;
          if (["error", "failure", "inactive", "in_progress", "queued", "pending", "success"].includes(latest?.state)) {
            state = latest.state;
            observedAt = statusText(latest.created_at);
          }
        } catch { /* Missing status stays unknown for this deployment. */ }
        return { id: deployment.id as number, environment, state, observedAt, commitSha: mergeSha,
          url: repoWeb + "/deployments" };
      }));
      return { status: "observed", items, partial: rows.length >= 5 };
    } catch { return { status: "source-unavailable", items: [], partial: false }; }
  };
  const [ci, review, deployment] = await Promise.all([runs(headSha), reviews(), deployments()]);
  const liveEvidence = async () => {
    if (!config.live || !mergeSha || config.live.commitSha.toLowerCase() !== mergeSha ||
      deployment.items[0]?.state !== "success")
      return { status: "not-verified", url: config.live?.url ?? null };
    // A digest is administrator-supplied; no GitHub credentials are sent to the site.
    try {
      const body = await (options.live ?? fetch)(config.live.url, {
        method: "GET", redirect: "error", cache: "no-store",
        headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(6000),
      });
      const value = await crypto.subtle.digest("SHA-256", await bytes(body, 2000000));
      const digest = Array.from(new Uint8Array(value), x => x.toString(16).padStart(2, "0")).join("");
      return { status: digest === config.live.sha256.toLowerCase() ? "configured-digest-matched" : "digest-mismatch",
        url: config.live.url, commitSha: mergeSha, sha256: digest, observedAt: new Date().toISOString() };
    } catch { return { status: "source-unavailable", url: config.live.url }; }
  };
  return { ...observations, ci, review, deployment, live: await liveEvidence() };
}
