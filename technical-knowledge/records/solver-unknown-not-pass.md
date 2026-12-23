<!-- metadata
{
  "id": "solver-unknown-not-pass",
  "title": "Solver unknown is not a pass",
  "tags": [
    "solver",
    "constraints",
    "schema",
    "verification",
    "limits"
  ],
  "capabilities": [
    "contract-drafting",
    "code-generation"
  ],
  "phases": [
    "contract",
    "build"
  ],
  "roles": [
    "schema-check",
    "consistency-checker",
    "goal-reviewer",
    "phase-integrator"
  ],
  "taskKinds": [
    "schema-check",
    "consistency-check",
    "goal-review",
    "phase-integrate"
  ],
  "source": {
    "repo": "E-AI-MODEL/eainesy",
    "path": "src/lib/eainesy/z3cert.ts",
    "revision": "2ebca38d6c35cf1259c2cc32cc5816b08badafeb",
    "url": "https://github.com/E-AI-MODEL/eainesy/blob/main/src/lib/eainesy/z3cert.ts",
    "license": "No root LICENSE found; no code reused"
  },
  "status": "source-inspected",
  "conditions": "Use explicit constraint inputs and preserve unresolved outcomes.",
  "limits": "Numerical consistency is not semantic correctness; no solver is installed or invoked by this knowledge record.",
  "related": [],
  "supersedes": []
}
-->

Distinguish satisfiable, unsatisfiable, unknown and skipped; preserve bounded execution and do not count unknown or skipped as successful verification.
