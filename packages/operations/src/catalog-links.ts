/** Reviewed pointers into this checkout, not registrations or release approvals. */
type Link = {
  mode: "registry-adapter" | "component";
  module: string;
  entry: string;
  test: string;
  scope: string;
  workerIds?: readonly string[];
};
const links = {
  "mission-planner": {
    mode:"component", module:"packages/operations/src/planner.ts", entry:"proposeMissionPlan",
    test:"tests/planner.test.ts", scope:"Maakt een planvoorstel via de lokale modelroute; geeft geen uitvoertoestemming.",
  },
  "replan-specialist": {
    mode:"component", module:"packages/operations/src/replan.ts", entry:"proposeMissionRevision",
    test:"tests/replan-proposal-api.test.ts", scope:"Stelt een planwijziging voor bij een bestaande opdracht.",
  },
  "repo-search": {
    mode:"registry-adapter", module:"packages/operations/src/reposearch.ts", entry:"searchLocalRepository",
    test:"tests/reposearch.test.ts", scope:"Zoekt alleen in de lokaal geconfigureerde repository.",
    workerIds:["repo-search"],
  },
  "typescript-code": {
    mode:"component", module:"packages/operations/src/code-worker.ts", entry:"LocalCodeWorkspace",
    test:"tests/local-code-worker.test.ts", scope:"Doet begrensde codevoorstellen in een lokale werkmap; geen automatisch inzetbare agent voor iedere TypeScript-taak.",
  },
  "worker-assembler": {
    mode:"component", module:"packages/operations/src/source-worker-builder.ts", entry:"buildTextWorker",
    test:"tests/source-worker-builder.test.ts", scope:"De lokale broncodebuilder maakt en test TypeScript uit toegestane tekststappen. De bestaande opdracht-Builder en cloudroute behouden hun vaste recepten.",
    workerIds:["text-inspector","csv-dashboard-renderer"],
  },
  "unit-test-runner": {
    mode:"component", module:"packages/operations/src/docker-project-suite.ts", entry:"runIsolatedProjectSuite",
    test:"tests/project-suite.test.ts", scope:"Draait een afgebakende lokale testsuite in Docker als die omgeving beschikbaar is.",
  },
  "quality-measurement": {
    mode:"component", module:"packages/operations/src/registry.ts", entry:"applyOps",
    test:"tests/operations-quality.test.ts", scope:"Registreert bewijs per workerversie en testsuite; meet niet zelf de inhoudelijke kwaliteit.",
  },
} satisfies Record<string,Link>;

export const catalogLink=(id:string):Link|null=>
  Object.hasOwn(links,id)?structuredClone(links[id as keyof typeof links]):null;

export const catalogLinkIds=()=>Object.keys(links);
