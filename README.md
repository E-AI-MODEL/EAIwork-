<p align="center">
  <img src="docs/assets/eai-work-hero.svg" alt="EAI work: evidence-first work graph" width="100%">
</p>

# EAI work

**New to EAIwork?** [Start EAIwork on your own computer in three minutes](docs/START-HIER.md) (Dutch guide). It explains the starting command and the difference between the demo and a persistent local session.

**Split work into the smallest checkable questions. Keep evidence and its origin visible. Derive status instead of editing it.**

EAI work is an evidence-first workbench. AI may propose an answer, flag a problem or lower confidence. It may not raise the status of its own output. Stronger status comes from person-attached evidence, independent origins or deterministic non-LLM checks.


<!-- eaiwork:generated-status:start -->
## What works today

This overview describes what is in this checkout. It is not a live deployment or worker count.

### How EAIwork develops its own worker catalogue

Every hour, GitHub Actions starts the catalogue factory on main (minute 23 UTC; scheduling may be delayed). The factory restores the last independently reviewed shelf, verifies the exact candidate code and contracts, and runs existing reviewed workers on the next local build plan. Dependencies control eligibility; the resource planner selects within the budget. A separate job verifies the new candidate and its fixtures, retaining the original certificates. A successful scheduled round automatically stages missing packages and the regenerated README into a durable candidate branch and draft PR, if repository policy permits. The next round reuses verified prior packages for internal planning without waiting for production admission. No model-generated proposal or uploaded code is executed; every executable recipe and test is pinned in the checkout. Main and production release remain a separate decision.

Follow [scheduled builds and independent review](https://github.com/E-AI-MODEL/EAIwork-/actions/workflows/catalogue-role-factory.yml) · [automatic candidate staging](.github/workflows/catalogue-candidate-pr.yml) · [README maintenance](.github/workflows/readme-sync.yml). Each round records input/output, worker-source and receipt hashes, selection, blocked dependencies, build result and independent review. An empty round explicitly reports no new implementation; an unavailable prior shelf or failed check stops the chain.

| Part | What it does | Evidence |
| --- | --- | --- |
| GitHub account intake | Finds visible repositories and reports skipped or unavailable checks. | [Code](packages/operations/src/account-intake.ts) · [Tests](tests/account-intake.test.ts) |
| CI triage | Records failed jobs against a run and commit. Does not claim to know the cause. | [Code](packages/operations/src/ci-triage.ts) · [Tests](tests/ci-triage.test.ts) |
| Worker inventory | Distinguishes designs, linked code, registered versions and runtime availability. | [Code](packages/operations/src/repo-intake.ts) · [Tests](tests/worker-catalog.test.ts) |
| TypeScript source builder | Generates executable candidates from reviewed text operations and tests the exact source. | [Code](packages/operations/src/source-worker-builder.ts) · [Tests](tests/source-worker-builder.test.ts) |
| Automatic CI candidate build | Builds, tests and admits one fixed local CI worker against its version contract and source hash. It does not repair the target repository. | [Code](packages/operations/src/ci-source-worker.ts) · [Tests](tests/ci-source-worker.test.ts) |
| Worker certificate | Can sign and verify a worker version’s contract, exact source and fixture results with a configured trusted key. | [Code](packages/operations/src/worker-certificate.ts) · [Tests](tests/worker-certificate.test.ts) |
| Live worker coverage check | Separately checks worker certificates and hosted evidence on the same commit. Incomplete coverage is not merge-ready. | [Code](packages/operations/src/live-worker-coverage.ts) · [Tests](tests/live-worker-coverage.test.ts) |
| Twice-daily GitHub pilot | Defines two scheduled rounds for two public repositories, with journal restore. The workflow file does not prove a live run. | [Code](.github/workflows/repo-review.yml) · [Tests](tests/repo-review-checkpoint.test.ts) |
| Catalogue candidate recovery | Builds approved missing packages and quarantines byte or contract drift; a separate reviewer checks the checkpoint. | [Code](packages/operations/src/catalogue-builder.ts) · [Tests](tests/catalogue-builder.test.ts) |
| Candidate factory and supervisors | Historical fixed cohorts of 100 text-processing variants each, independently reviewed. Once exhausted, the workflow reports no new implementation. Three trial supervisors coordinated local candidate tasks in the first cohort. | [Code](.github/workflows/candidate-factory.yml) · [Tests](tests/candidate-cohort.test.ts) |
| Catalogue role factory | Builds one missing reviewed role, verifies exact source and retains the original certificate. Reports no new implementation when no reviewed recipe remains. | [Code](.github/workflows/catalogue-role-factory.yml) · [Tests](tests/catalogue-role-factory.test.ts) |
| New-role proposal pair | The local model drafts an existing gap assignment and separate novel-role proposal. Both remain inert until reviewed code and independent fixtures are approved. | [Code](packages/operations/src/catalogue-proposals.ts) · [Tests](tests/catalogue-proposals.test.ts) |
| Strict build contract | Turns a role proposal into closed input and output shapes, examples and refusals. Incomplete, contradictory or duplicate contracts are refused. A contract grants no status or permission. | [Code](packages/operations/src/build-contract.ts) · [Tests](tests/build-contract.test.ts) |
| Autonomous worker builder | One local model writes code for a contract, another writes its own version without seeing it, and both must agree on generated inputs. The code runs as a black box that never receives the expected answers. Output is a tested candidate, not an admitted worker. | [Code](packages/operations/src/autonomous-builder.ts) · [Tests](tests/autonomous-builder.test.ts) |
| Autonomy gate | Judges an autonomously built candidate without a model: paths, contract, source, cases, hashes, repeated answers and deliberate faults. A fixed set of bad candidates must stay refused. It records a verdict and does not merge. | [Code](packages/operations/src/autonomy-gate.ts) · [Tests](tests/autonomy-gate.test.ts) |
| Contract drafter and seed contracts | Drafts a contract with a local model in small steps and keeps only examples it answers the same way twice. Six hand-written seed contracts give the builder a start; they contain no implementation. | [Code](packages/operations/src/contract-drafter.ts) · [Tests](tests/contract-drafter.test.ts) |
| Autonomous loop | Scheduled hourly at minute 47 UTC. With AUTONOMY_ENABLED set to true, a bounded loop stores gate-accepted workers on autonomy/workers, rechecks and repairs failures, and can promote a tested set to main at most once a day. This grants no production execution rights. | [Code](packages/operations/src/autonomy-round.ts) · [Tests](tests/autonomy-round.test.ts) |
| Factory work by factory workers | Plans and checks build rounds with admitted workers in the isolated runner. Fixed code verifies each answer; a refused answer stops the tasks that depend on it. Every run leaves a hash-chained receipt. | [Code](packages/operations/src/factory-round.ts) · [Tests](tests/factory-round.test.ts) |
| README maintenance | Rebuilds this section and proposes a README-only change if it is out of date. | [Code](.github/workflows/readme-sync.yml) · [Tests](tests/readme-status.test.ts) |

**Worker catalogue:** 7 of 56 roles have explicit code links. Separately, 11 roles have reviewed candidate recipes. The checkout stores 6 current factory role packages and 5 earlier catalogue role packages, plus three earlier trial supervisors. These groups can overlap; none is a count of active workers.

**Autonomously built packages stored in this checkout:** [contradiction-reviewer](generated/workers/contradiction-reviewer/), [goal-reviewer](generated/workers/goal-reviewer/), [handoff-writer](generated/workers/handoff-writer/), [phase-integrator](generated/workers/phase-integrator/), [requirements-analyst](generated/workers/requirements-analyst/), [result-integrator](generated/workers/result-integrator/), [schema-check](generated/workers/schema-check/). Storage does not grant execution rights outside the factory's own isolated rounds. See [the autonomous builder](docs/autonomous-builder.md) and its [workflow runs](https://github.com/E-AI-MODEL/EAIwork-/actions/workflows/autonomous-builder.yml) for separate build and promotion evidence.

The [role inventory below](#architecture-and-worker-map) distinguishes stored packages from linked components and plans. Actual invocation and collaboration are documented in the latest reviewed round, not inferred from storage.

**Release boundary:** the fixed-recipe catalogue factory stages draft PRs; the separate autonomous builder has a switch-controlled, bounded promotion and rollback path for generated packages. Neither establishes unrestricted worker creation, general-purpose orchestration or production deployment.
A full live scan across private and public repositories is not established by this overview.

See [repository intake and worker setup](docs/repository-intake.md). This section is generated with `npm run readme:update`.
<!-- eaiwork:generated-status:end -->

## What it looks like

The browser workbench is built around the parts that matter during review:

- a **work graph** grouped by cluster;
- a visible **status distribution**, never one aggregate score;
- **dependency markers** on each atomic question;
- a separate **evidence inspector** with observer, registered source, validity, the rule and evidence that carry the status, and what the next status needs;
- **actions in place**: give an answer and attach evidence from the inspector, within the token's write scope;
- a **review queue** for rule flags, weak prerequisites, coverage prompts, model proposals that need a person or are outdated, checks that need a re-run and lowered confidence;
- an **append-only log integrity** indicator.

<p align="center">
  <img src="docs/assets/status-ladder.svg" alt="EAI work evidence status ladder" width="100%">
</p>

## The model

Every job is described as a pack of **atoms**. An atom is one question with one typed answer. `unknown` is always valid.

Status follows this ladder:

`unknown → assumption → claim → observed → checked → proven`

The transition is asymmetric, and every step up needs a footing that can be pointed at. Nothing is granted by count alone.

| Status | What carries it |
|---|---|
| `assumption` | An answer with no counted support. A model answer starts here and a model can never lift it. |
| `claim` | Supporting evidence that is reported, not seen first-hand. |
| `observed` | At least one first-hand supporting item. |
| `checked` | A first-hand item corroborated by an independent second item. |
| `proven` | A deterministic, server-registered check that is grounded. |

**Independent** means the two items share no link: a different registered source *and* a different observer. Two people who looked at the same form are one origin. One person who looked at two documents is one observer. Evidence that cites no registered source still supports an answer, but it cannot corroborate anything, because nothing ties it to a distinct origin.

**Grounded** means the check shows what it stands on. A check proves on its own when it consulted a registered source, or when every other atom it read is itself first-hand or stronger. A check that only re-reads the answer it is attached to restates that answer and is not counted, unless independent evidence stands beside it. The server records the values a check read; when one of them changes, the check stops supporting until it is re-run. This is how the system earns more trust without a person in every loop: its proofs are reproducible and they expire with their inputs.

Contradicting evidence caps an atom at `claim`. Each derived status reports the rule that produced it, the evidence that carries it and what the next status would need. Status is recalculated from the event log and current evidence each time.

A model cannot raise status, but its work is not a black box. Every worker proposal records what the model was given: the registered sources, the input values and a hash of the exact capsule. A proposal whose inputs have since changed is listed as outdated. An unevidenced model proposal on a high-impact atom, with `unknown` winning or with a low self-reported probability is listed as **needs a person**. These are review signals: they never change status, and the probability itself is never shown as a score.

In the HTTP server, evidence origin is assigned by the server: from the registered source a person or system cites, or from the actor identity when none is cited. A client cannot create extra independent origins by changing a lineage string, and cannot cite a source that only feeds atoms it may not read. `check.passed` is server-generated only.

Every token maps to a principal with explicit `read`, `write`, `checks`, `workers` and optional `audit` permissions. Local source-code operations also require a separate `code: true` capability. Existing audit tokens do not gain access to code by default. Access is default-deny. State, explanations, dependencies, rule output, checksums and review data are filtered to the atoms that principal may read. Deterministic checks declare their own `reads` set; a caller must be allowed to read every declared input, and the check receives only that scoped state.

Model workers are isolated differently from ordinary API principals. A pack declares each worker's allowed dependency values, opaque source handles and context limits. The server builds an `AtomCapsule` containing its local question, optional typed claim-verification contract, choices and bounded authorized inputs. The model never receives the atom id, pack, cluster, sibling atoms, status, evidence, lineage, project goal or caller-supplied context. Public API tokens may not represent model actors, and every atom execution opens a fresh single-use model session. The worker scheduler can be execute-only: no state read, no normal event writes and a bodyless 204 response that does not reveal the model result or whether that result was accepted into state. See [docs/worker-isolation.md](docs/worker-isolation.md) and [docs/atomic-claim-contract.md](docs/atomic-claim-contract.md).

**Model freedom, bounded authority:** provider choice and reasoning ability are separate from evidence promotion. Optional, richer model adapters may suggest exact passages from the atom's local context; an independent, read-only observer checks that those passages exist, **not** that they prove the claim. Strong models are not required to use UMDT/SSL or a citation heuristic. Default model outputs, response routes, actor permissions and append-only evidence/status rules remain unchanged. See [Model-capability-neutral design](docs/model-capability-neutral.md).

## System shape

```text
pack.json
   │
   ├── atoms + dependencies + rules
   │
   ▼
append-only event log ──► replay ──► derived atom state
        ▲                              │
        │                              ├── distributions
person / worker capsule / check        ├── review signals
                                       └── evidence inspector
```

The core package has no network access. The server owns actor identity, event ids and time. Attempts to bypass status rules are rejected and stay observable through the event flow.

<!-- eaiwork:generated-architecture:start -->
## Architecture and worker map

### Organisation in operation

Built from the ledger, packages and receipts in this checkout. A number is the count of accepted runs of the stored version. Each round adds its receipt to [autonomy/workers](https://github.com/E-AI-MODEL/EAIwork-/tree/autonomy/workers/generated); this page follows when a role changes status, at most once a day.

```mermaid
flowchart TB
  classDef none stroke-dasharray: 4 4
  subgraph MACRO["Macro · trusted code, no worker"]
    ROUND["Factory round: reads state, checks every answer, acts on it"]
    GATE["Gate and ledger: admit, switch off, promote"]
  end
  subgraph PLAN["Micro · plan the round"]
    SCOPE["Separate local work from decisions<br/>risk-planner · 35×"]
    PROGRESS["Integrate progress of earlier builds<br/>phase-integrator · 33×"]
    CHOOSE["Choose builds within budget<br/>resource-planner · 33×"]
  end
  BUILD["Builder: two local models, isolated tests"]
  subgraph CHECK["Micro · check the round"]
    FORM["Check build records<br/>schema-check · 33×"]
    SOURCES["Compare sources<br/>consistency-checker · 33×"]
    DELIVERY["Compare planned and delivered<br/>delivery-check · 33×"]
    BACKLOG["Integrate the backlog<br/>result-integrator · 33×"]
    TRACE["Report provenance<br/>provenance-reporter · 2×"]
  end
  ROUND --> SCOPE & PROGRESS
  SCOPE & PROGRESS --> CHOOSE --> BUILD --> FORM --> SOURCES --> DELIVERY --> BACKLOG --> TRACE
  DELIVERY -->|eligible builds| GATE
  BACKLOG -->|next round| ROUND
  GATE -->|admitted workers| ROUND
```

| Worker | Made by | Version | Status | Accepted runs | Refused | Last run |
| --- | --- | --- | --- | --- | --- | --- |
| [handoff-writer](generated/workers/handoff-writer/worker.js) | the factory itself | 0.1.0 | Used by the factory | 12 | 0 | 51696435281-1 |
| [phase-integrator](generated/workers/phase-integrator/worker.js) | the factory itself | 0.1.0 | Used by the factory | 33 | 0 | 51704223678-1 |
| [result-integrator](generated/workers/result-integrator/worker.js) | the factory itself | 0.1.0 | Used by the factory | 33 | 0 | 51704223678-1 |
| [schema-check](generated/workers/schema-check/worker.js) | the factory itself | 0.1.0 | Used by the factory | 33 | 0 | 51704223678-1 |
| [consistency-checker](evidence/catalogue-role-factory/consistency-checker/worker.ts) | reviewed recipe | 0.1.0 | Used by the factory | 33 | 0 | 51704223678-1 |
| [delivery-check](evidence/legacy-catalogue-shelf/catalogue/delivery-check/worker.ts) | reviewed recipe | 0.1.0 | Used by the factory | 33 | 0 | 51704223678-1 |
| [provenance-reporter](evidence/catalogue-role-factory/provenance-reporter/worker.ts) | reviewed recipe | 0.1.0 | Used by the factory | 2 | 0 | 51704223678-1 |
| [resource-planner](evidence/catalogue-role-factory/resource-planner/worker.ts) | reviewed recipe | 0.1.0 | Used by the factory | 33 | 0 | 51704223678-1 |
| [risk-planner](evidence/catalogue-role-factory/risk-planner/worker.ts) | reviewed recipe | 0.1.0 | Used by the factory | 35 | 0 | 51867113267-1 |
| [contradiction-reviewer](generated/workers/contradiction-reviewer/worker.js) | the factory itself | 0.1.0 | Ready for factory use, not used yet | 0 | 0 | – |
| [goal-reviewer](generated/workers/goal-reviewer/worker.js) | the factory itself | 0.1.0 | Ready for factory use, not used yet | 0 | 0 | – |
| [requirements-analyst](generated/workers/requirements-analyst/worker.js) | the factory itself | 0.1.0 | Ready for factory use, not used yet | 0 | 0 | – |
| [dependency-mapper](evidence/legacy-catalogue-shelf/catalogue/dependency-mapper/worker.ts) | reviewed recipe | 0.1.0 | Ready for factory use, not used yet | 0 | 0 | – |
| [phase-planner](evidence/catalogue-role-factory/phase-planner/worker.ts) | reviewed recipe | 0.1.0 | Ready for factory use, not used yet | 0 | 0 | – |
| [source-deduplicator](evidence/legacy-catalogue-shelf/catalogue/source-deduplicator/worker.ts) | reviewed recipe | 0.1.0 | Ready for factory use, not used yet | 0 | 0 | – |
| [source-versioner](evidence/legacy-catalogue-shelf/catalogue/source-versioner/worker.ts) | reviewed recipe | 0.1.0 | Ready for factory use, not used yet | 0 | 0 | – |
| [statistics-analyzer](evidence/legacy-catalogue-shelf/catalogue/statistics-analyzer/worker.ts) | reviewed recipe | 0.1.0 | Ready for factory use, not used yet | 0 | 0 | – |
| [task-decomposer](evidence/catalogue-role-factory/task-decomposer/worker.ts) | reviewed recipe | 0.1.0 | Ready for factory use, not used yet | 0 | 0 | – |

**Recorded factory rounds:** 35. Latest: run 51867113267-1, chose nothing.

The 3 earlier trial supervisors (candidate-delivery-guard, candidate-mission-planner, candidate-phase-dispatcher) are the same code under different names (1 implementation). The factory loop does not use them.

### Intended organisation

The design the project works toward. A box here is not a claim that it runs.

<details>
<summary>Complete target organogram and worker lifecycle</summary>

```mermaid
flowchart TB
  subgraph ENTRY["Intake and direction"]
    OWNER["Owner: intent, limits and release rules"]
    SIGNAL["Job intake: approved requests and repository signals"]
    CLOCK["GitHub Actions: scheduled and on-demand trigger"]
  end
  subgraph MACRO["Macro · govern the mission"]
    PLAN["Chief planner: goal, expected result and boundaries"]
    REVIEW_PLAN["Replanner: adjust when evidence or work changes"]
    MISSION["Mission plan: phases, dependencies, budget and stop rules"]
  end
  subgraph MICRO["Micro · organise one phase"]
    PHASE["Phase planner: decompose, order and allocate work"]
    DISPATCH["Orchestrator and scheduler: assign and resume"]
    REGISTRY["Registry: version, contract, adapter and authority"]
    FOUND{"Eligible worker available?"}
    INTEGRATE["Integrator: assemble, check consistency and hand off"]
  end
  subgraph NANO["Nano · one bounded action"]
    INPUT["Scoped task or isolated AtomCapsule"]
    WORK["Worker: search, analyse, produce or check"]
    OUTPUT["Typed result and execution receipt"]
  end
  subgraph FACTORY["Parallel Factory · create and maintain workers"]
    NEED["Build backlog: capability gap, defect or drift"]
    SPEC["Builder planner: define contract, scope and candidate version"]
    BUILD["Builder or repair worker: produce code and build proof"]
    PACK["Candidate: code, contract, test manifest and certificate"]
    CHECK["Independent checker: run separate tests against exact version"]
    ADMIT{"Meets scoped release policy?"}
    HOLD["Hold: repair, quarantine or request a decision"]
  end
  subgraph RECORD["Evidence, accountability and interfaces"]
    OPS["Operations journal: assignments, outcomes and checkpoints"]
    EVIDENCE["Evidence engine: provenance and derived claim status"]
    MONITOR["Monitor: contract drift, quality and missing capacity"]
    GHUI["GitHub run summaries, artifacts and release evidence"]
    DOCS["README organogram and role catalogue"]
  end
  OWNER --> SIGNAL
  CLOCK --> SIGNAL
  SIGNAL --> PLAN
  PLAN --> MISSION
  REVIEW_PLAN --> MISSION
  MISSION --> PHASE
  PHASE --> DISPATCH
  REGISTRY --> DISPATCH
  DISPATCH --> FOUND
  FOUND -->|eligible| INPUT
  FOUND -->|gap| NEED
  INPUT --> WORK
  WORK --> OUTPUT
  OUTPUT --> INTEGRATE
  INTEGRATE --> OPS
  INTEGRATE -->|changed premise or constraint| REVIEW_PLAN
  INTEGRATE -->|deliverable| OWNER
  CLOCK -->|build round| NEED
  NEED --> SPEC
  SPEC --> BUILD
  BUILD --> PACK
  PACK --> CHECK
  CHECK --> ADMIT
  OWNER -->|defines policy| ADMIT
  ADMIT -->|approved for scope| REGISTRY
  ADMIT -->|not approved| HOLD
  HOLD -->|repair proposal| NEED
  DISPATCH -->|checkpoint| OPS
  OPS -->|resume| DISPATCH
  OUTPUT --> OPS
  WITNESS["Independent source or registered check"]
  OPS -->|only as a registered input| WITNESS
  WITNESS -->|derived evidence only| EVIDENCE
  OPS --> MONITOR
  EVIDENCE --> MONITOR
  MONITOR -->|drift or gap| NEED
  MONITOR -->|block affected version| HOLD
  OPS --> GHUI
  PACK --> GHUI
  CHECK --> GHUI
  REGISTRY -.-> DOCS
```

| Level | Responsibility | Handoff |
| --- | --- | --- |
| Macro | Own the mission: original intent, boundaries, expected result and replan decisions. | A phase plan with dependencies, permissions, budget and stop conditions. |
| Micro | Decompose a phase, find authorised workers, supervise execution and integrate outputs. | Work orders down; typed results, blocked tasks and decisions back up. |
| Nano | Perform one bounded action, or independently check one result. A model receives only its scoped input. | Result or explicit stop, with a receipt for the exact worker version and inputs. |
| Factory | Turn capability gaps into candidate contracts, code and tests. The Builder does not admit its own output. | Candidate package to a separate checker; release binds the approved version and rights. |
| Control | Track versions, drift, proofs and recovery. Keep execution success separate from evidence strength. | Verified records to the registry and journal; repair or quarantine goes back to the Factory. |

**Worker lifecycle:** need → contract → candidate code → build tests and certificate → separate check → scoped admission → execution → monitoring → repair, replacement or retirement.

**Execution paths:** local deterministic adapters for bounded data work; isolated AtomCapsules for model tasks; repository/project probes for code and CI metadata; GitHub Actions for schedules, build jobs and artifacts. They share the mission, registry and evidence principles, but an execution path does not inherit another path’s permissions.

See [mission plans](packages/operations/src/missions.ts), [Orchestrator and Builder](docs/orchestrator-builder.md), [worker isolation](docs/worker-isolation.md), [candidate factory](docs/candidate-factory.md), [repository intake](docs/repository-intake.md) and [live evidence checks](packages/operations/src/live-worker-coverage.ts).

</details>

<details>
<summary>All catalogue roles, grouped by phase, with checkout status</summary>

"Used" needs an accepted receipt for exactly the stored version. "Component" is code in this repository that the factory loop does not call.

| Phase | Catalogue role | Task type | Status here |
| --- | --- | --- | --- |
| Planning | Mission planner | `mission-plan` | [Component](packages/operations/src/planner.ts) |
| Planning | Phase planner | `phase-plan` | [Ready for factory use, not used yet](evidence/catalogue-role-factory/phase-planner/worker.ts) |
| Planning | Task decomposer | `task-decompose` | [Ready for factory use, not used yet](evidence/catalogue-role-factory/task-decomposer/worker.ts) |
| Planning | Dependency mapper | `dependency-map` | [Ready for factory use, not used yet](evidence/legacy-catalogue-shelf/catalogue/dependency-mapper/worker.ts) |
| Planning | Resource planner | `capacity-plan` | [Used by the factory](evidence/catalogue-role-factory/resource-planner/worker.ts) |
| Planning | Risk planner | `risk-plan` | [Used by the factory](evidence/catalogue-role-factory/risk-planner/worker.ts) |
| Planning | Replan specialist | `mission-replan` | [Component](packages/operations/src/replan.ts) |
| Planning | Goal reviewer | `goal-review` | [Ready for factory use, not used yet](generated/workers/goal-reviewer/worker.js) |
| Planning | Phase integrator | `phase-integrate` | [Used by the factory](generated/workers/phase-integrator/worker.js) |
| Discovery | Web search | `web-search` | Design only |
| Discovery | Research discovery | `research-search` | Design only |
| Discovery | Knowledge search | `knowledge-search` | Design only |
| Discovery | Repo search | `repo-search` | [Component](packages/operations/src/reposearch.ts) |
| Discovery | Documentation search | `docs-search` | Design only |
| Discovery | Legal source search | `legal-search` | Design only |
| Discovery | Source versioner | `source-version` | [Ready for factory use, not used yet](evidence/legacy-catalogue-shelf/catalogue/source-versioner/worker.ts) |
| Discovery | Source deduplicator | `source-dedupe` | [Ready for factory use, not used yet](evidence/legacy-catalogue-shelf/catalogue/source-deduplicator/worker.ts) |
| Discovery | Source reranker | `source-rank` | Design only |
| Analysis | Document extractor | `document-extract` | Design only |
| Analysis | Claim extractor | `claim-extract` | Design only |
| Analysis | Evidence mapper | `evidence-map` | Design only |
| Analysis | Contradiction reviewer | `contradiction-review` | [Ready for factory use, not used yet](generated/workers/contradiction-reviewer/worker.js) |
| Analysis | Methodology reviewer | `method-review` | Design only |
| Analysis | Statistics analyzer | `stats-analyze` | [Ready for factory use, not used yet](evidence/legacy-catalogue-shelf/catalogue/statistics-analyzer/worker.ts) |
| Analysis | Legal analyst | `legal-analyze` | Design only |
| Analysis | Data quality analyst | `data-quality` | Design only |
| Analysis | Requirements analyst | `requirements-analyze` | [Ready for factory use, not used yet](generated/workers/requirements-analyst/worker.js) |
| Analysis | Architecture analyst | `architecture-analyze` | Design only |
| Execution | API integration | `api-integrate` | Design only |
| Execution | Web content | `content-write` | Design only |
| Execution | TypeScript code | `typescript-code` | [Component](packages/operations/src/code-worker.ts) |
| Execution | Python code | `python-code` | Design only |
| Execution | SQL code | `sql-code` | Design only |
| Execution | HTML CSS | `html-css` | Design only |
| Execution | Document producer | `document-produce` | Design only |
| Execution | Spreadsheet processor | `spreadsheet-process` | Design only |
| Execution | Test author | `test-author` | Design only |
| Execution | Code refactor | `code-refactor` | Design only |
| Execution | Repository reuse | `repo-reuse` | Design only |
| Execution | Worker assembler | `worker-assemble` | [Component](packages/operations/src/source-worker-builder.ts) |
| Execution | Worker repair | `worker-repair` | Design only |
| Execution | Artifact formatter | `artifact-format` | Design only |
| Review | Citation check | `citation-check` | Design only |
| Review | Semantic check | `semantic-check` | Design only |
| Review | Schema check | `schema-check` | [Used by the factory](generated/workers/schema-check/worker.js) |
| Review | Unit test runner | `unit-test` | [Component](packages/operations/src/docker-project-suite.ts) |
| Review | Security review | `security-review` | Design only |
| Review | License review | `license-review` | Design only |
| Review | Accessibility review | `accessibility-check` | Design only |
| Review | Regression review | `regression-check` | Design only |
| Review | Quality measurement | `quality-measure` | [Component](packages/operations/src/registry.ts) |
| Integration | Result integrator | `result-integrate` | [Used by the factory](generated/workers/result-integrator/worker.js) |
| Integration | Consistency checker | `consistency-check` | [Used by the factory](evidence/catalogue-role-factory/consistency-checker/worker.ts) |
| Integration | Provenance reporter | `provenance-report` | [Used by the factory](evidence/catalogue-role-factory/provenance-reporter/worker.ts) |
| Integration | Delivery check | `delivery-check` | [Used by the factory](evidence/legacy-catalogue-shelf/catalogue/delivery-check/worker.ts) |
| Integration | Handoff writer | `handoff-write` | [Used by the factory](generated/workers/handoff-writer/worker.js) |

</details>

The architecture section and role list are checked by `npm run readme:check`. Regenerate the role list with `npm run readme:update`.
<!-- eaiwork:generated-architecture:end -->

## Autonomous worker development

The autonomous builder is separate from the fixed-recipe catalogue factory. It proposes new bounded contracts and implementations rather than repeatedly instantiating the same recipe.

- **Contract:** a local model drafts typed input and output, examples and refusal cases. Six handwritten seed contracts provide an initial workload; no implementation or rights are granted by the contract.
- **Independent implementation:** two local models from different families work from the same contract without sharing code. A deterministic test harness checks their results on generated inputs. Both implementations may still share a semantic error.
- **Isolation and gate:** the candidate runs without network, host environment variables or write access. The model-free gate checks exact files, repeated answers, hashes and deliberate code mutations. A gate pass is not proof of usefulness or semantic correctness.
- **Storage, repair and promotion:** when the switch is enabled, accepted packages are stored on `autonomy/workers`, with a hash-chained ledger. Each round tests existing packages again, suspends broken packages and tries repair. Three failed repairs stop that package. At most three new workers per day and one tested promotion to main per day are allowed. The promotion guard can undo the last promotion after repeated test failure.
- **Operation:** A round on main starts the next one, an hour after it began. GitHub also attempts one at minute 47 UTC, but skips many scheduled runs. The switch is `AUTONOMY_ENABLED=true`; a run already in progress may finish. Stored packages may do checked calculation for the factory's own rounds, in the isolated runner and nowhere else ([proposal 0003](proposals/0003-factory-uses-its-workers.md)). They get no publication or production permissions.

See [the autonomous builder and gate](docs/autonomous-builder.md), [its publication policy](proposals/0002-autonomous-workers.md) and [workflow runs](https://github.com/E-AI-MODEL/EAIwork-/actions/workflows/autonomous-builder.yml). The storage paths and actual test results, rather than a green workflow alone, establish what was built.

## Run it locally

Three ways to start, all bound to `127.0.0.1`. Requires Node `22.18+`.

| Goal | Command | What you get |
|---|---|---|
| Look around with example data | `npm run demo:dashboard` | A temporary server with five tested local workers and four example missions. Data is deleted on exit. |
| Work with your own local model | `npm run local:ollama` | Ollama proposes work plans; you approve them. Missions and logs are kept in `~/.eaiwork/local`. |
| Let a model change code under control | `npm run local:ollama -- --example` | Adds the code worker on a fresh example project: proposal, syntax check, isolated Docker test, your yes or no, apply, restore. Use `--worktree=/path/to/project` for your own project. |

Open the link printed in the terminal; it connects directly. The token travels in the URL fragment, which is never sent to a server, and it is removed from the address bar on arrival. You can also open the plain address and paste the token. Ollama must be running with at least one model (`ollama pull qwen2.5-coder:3b`); the Docker test needs `docker pull node:22-alpine` and a local Docker socket. Nothing is sent to a cloud model and nothing is published.

What the local server does and does not do:

- **A model proposes; it never approves.** A start budget limits already authorised local tasks. It does not authorise a new plan, apply a code change or release a worker.
- **Code is tested before it is applied.** The proposed bytes run against the chosen test in a container without network, without your project mounted and without write access, on a local Docker socket only. A change that reaches into the process or the test harness is refused, and only named tests that really ran count as a pass.
- **The result is visible where you work.** When a code assignment is finished, the Codeworker page shows whether every applied change has a passing isolated test, and links to the evidence view with the rule and the evidence that carry that status.
- **Interrupted work is not repeated blindly.** After a restart, unfinished file changes are shown for review and new changes are blocked until that is done.
- **Recorded work becomes evidence by a rule, not by assertion.** With a code workspace the evidence view carries one extra question: *does every applied code change have a passing isolated test for exactly the applied bytes?* A deterministic rule over the operations journal answers it. When it holds, the atom is `proven` with the journal as its registered source. When an untested change is applied, the proof is withdrawn; it returns when the rule holds again. No person and no model sets that status.

Step-by-step guides (Dutch): [first local run](docs/local-ollama-first-run.md), [the example software package](docs/local-demo-softwarepakket.md). All documents: [docs/index.md](docs/index.md).

## Run the evidence server

Requires Node `22.18+`. No runtime dependencies are required.

```bash
npm test
npm run lint:pack
npm run replay:demo
cp tokens.example.json tokens.json
# Replace every REPLACE_... key with a random secret, for example:
# openssl rand -hex 32

openssl genpkey -algorithm Ed25519 -out witness-private.pem
openssl pkey -in witness-private.pem -pubout -out witness-public.pem
mkdir -p ../eai-witness

EAI_TOKENS=tokens.json \
EAI_WITNESS_DIR=../eai-witness \
EAI_WITNESS_PRIVATE_KEY=./witness-private.pem \
EAI_WITNESS_PUBLIC_KEY=./witness-public.pem \
npm run serve
```

Open `http://127.0.0.1:8787`. The server requires an explicit `EAI_TOKENS` file, rejects placeholder/example tokens and binds to `127.0.0.1` by default. It also requires an Ed25519-signed, cryptographically chained witness journal outside `EAI_DIR`. Put that witness directory on a separate mounted volume or other rollback-resistant storage in deployments where datastore rollback must remain detectable. Keep the private key in a secret store or protected mount. Set `EAI_HOST` only when you deliberately want to expose the service on another interface.

Existing deployments with non-empty logs need one explicit trust-on-first-use step before first start with this version:

```bash
eai verify-local ./data
eai bootstrap-witness ./data ../eai-witness ./witness-private.pem ./witness-public.pem
eai verify-log ./data ../eai-witness ./witness-public.pem
```

Only bootstrap a log whose local chain and current head you already trust. After bootstrap, use `verify-log` for full verification; `verify-local` checks only the datastore itself.

The HTTP write path uses a cached verified head and file fingerprints, so normal writes and rejected requests do not rescan the full event or witness history. Startup, `verify-log` and audit verification still perform a full chain check. Any external change to tracked log/head/witness files invalidates the fast path and forces full verification.

The server also takes an exclusive writer lock for the lifetime of the process. `EAI_DIR` is forced to mode `0700` and tracked files to `0600`; the witness directory is also `0700`. Run EAIwork under a dedicated OS account and do not grant other processes direct write access to `EAI_DIR`. Supported writes are serialized through the Store.

Useful CLI commands:

```text
eai lint-pack <pack.json>
eai replay <pack.json> <events.jsonl>
eai explain <pack.json> <events.jsonl> <atom>
eai report <pack.json> <events.jsonl> [goal-atom,...]
eai agree <answersA.json> <answersB.json>
eai project-check <project-dir> <site|app|code|docs> <operations-dir> [run-id] [--retry]
eai verify-local <data-dir>
eai verify-log <data-dir> <witness-dir> <public-key.pem>
eai bootstrap-witness <data-dir> <witness-dir> <private-key.pem> <public-key.pem>
```

## EAIgit: local project checks

EAIgit runs existing EAIwork project workers locally without executing project scripts:

```bash
node packages/cli/src/eai.ts project-check ./my-project site ./my-operations
```

The project engine inventories files, checks JavaScript and Python syntax, and records findings, result hashes and source context in the existing operations journal. The console prints a run ID. Reuse that ID to check results after interruption; a failed read-only step gets one final retry only with `--retry`. The original source must remain accessible. Execution stops when results diverge.

This read-only check does not establish that a website or program works, and its journal is not independently signed test evidence. The public EAIgit wizard is not connected to this local engine. Editing project files, executing unknown scripts and publishing are outside this command.

## Repository map

| Path | Purpose |
|---|---|
| `packages/core` | Derivation, validation, replay, rules, analysis, agreement and calibration. No network. |
| `packages/server` | Token-derived identity, hash-chained event storage and HTTP API. |
| `packages/client` | Dependency-free evidence-first workbench. |
| `packages/gateway` | AtomCapsule builder, local-only Ollama provider, mock adapter and optional citation proposals. |
| `packages/evidence` | Pure source-reference integrity observer. No semantic proof or status writer. |
| `packages/cli` | Pack linting, replay, explanation, reports, agreement and log verification. |
| `packages/operations` | Execution layer: worker registry, missions, scheduler, leases, local code worker, isolated Docker tests, release dossier, and the rule that turns recorded work into evidence. Its own hash-chained journal. |
| `prototypes/dashboard` | The task-first dashboard served at `/dashboard` by the local launchers. |
| `scripts` | Local launchers (`demo:dashboard`, `local:ollama`) and the separate local text executor. |
| `examples` | The small example project used by the code worker proof. |
| `schema/v0.1` | Draft JSON Schema. Not yet enforced in code. |
| `conformance` | Behavioral vectors any compatible implementation should pass. |
| `packs` | Example packs. Current data is invented demo data. |
| `evidence` | Research bibliography, reviewed current and legacy catalogue worker packages, certificates and trial supervisor evidence. |
| `generated` | Autonomously generated packages and their ledger when present in the checkout. |
| `proposals` | Design proposals. |
| `docs` | Architecture and interface notes. |

## Guarantees

- **Derived status:** no actor edits status directly.
- **Model asymmetry:** models may not raise status or impersonate a person.
- **Server-controlled independence:** public clients cannot mint extra evidence origins; origin comes from a registered source or, failing that, from the actor identity and then cannot corroborate.
- **Grounded proof:** `proven` requires a server-registered deterministic check that is grounded in a registered source, in first-hand premises or in independent evidence. The proof lapses when a value the check read changes. Public clients cannot submit `check.passed`.
- **No status without a footing:** every derived status names its rule, the evidence that carries it and what the next status needs.
- **Scoped authorization:** principals only see and modify explicitly permitted atoms; audit, check and worker execution are separate permissions.
- **Anatomical worker isolation:** model workers receive only server-built atom capsules with declared local inputs and bounded source context. No public model tokens, free caller-context or shared worker chat is available.
- **Replayable state:** state is rebuilt from an append-only hash-chained log.
- **Signed rollback detection:** event and rejection heads are Ed25519-signed into cryptographically chained witness journals outside the datastore. Datastore rollback is detected while the witness store remains outside the rollback domain.
- **Visible uncertainty:** reporting is a distribution over atom statuses, not one score.
- **Review wording:** no flags means “not detected”, not “safe”.
- **Execution earns no authority by running:** a finished task or a green test is a journal entry. It reaches the ladder only through a registered deterministic check, which states its source and is withdrawn when its rule stops holding.
- **Answer provenance:** the inspector names who proposed the current answer. That is provenance only and never an input to status.

The normative behavior of the status ladder lives in `conformance/vectors/`. The server trust boundaries in [SECURITY.md](SECURITY.md) are normative as well and are enforced by `tests/server.test.ts`; they are not yet expressed as vectors. If this README, the specification and a conformance vector disagree, the mismatch should be fixed explicitly in a PR.

## Executable code proof

The local code-plan API returns a `proof` for every plan. A successful Docker project test on the exact planned source and test files makes its status `current`; changed or untested manifest files make it `stale`. That proof covers only the plan and does not establish unrelated evidence claims.

`npm test` runs the ordinary checks. CI also runs required Docker tests and a separate first-product proof using a real local Ollama model. See [documentation](docs/index.md) and [release history](CHANGELOG.md).

## Current limits

- The local workbench is not a production multi-user authentication or database service. Full runtime schema enforcement, pack authoring UI and independent end-to-end semantic evidence verification remain incomplete.
- Local workers, scheduled catalogue builds and autonomous candidate generation are distinct execution paths. They do not form a generally available self-organising production worker pool.
- The operations journal is hash-chained but does not have the evidence ledger's separate signed witness. Model-generated tests can share semantic mistakes, and a passing test does not grant authority.
- Synthetic benchmarks and the experimental atom-versus-whole comparison do not establish real-world benefit. See [interface notes](docs/interface-notes.md) for the documented design references.
