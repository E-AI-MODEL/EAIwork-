<!-- metadata
{
  "id": "manifest-before-evaluation",
  "title": "Manifest-controlled ordered evaluation",
  "tags": [
    "manifest",
    "phase",
    "integration",
    "schema"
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
    "phase-integrator",
    "result-integrator",
    "phase-planner",
    "schema-check"
  ],
  "taskKinds": [
    "phase-integrate",
    "result-integrate",
    "phase-plan",
    "schema-check"
  ],
  "source": {
    "repo": "E-AI-MODEL/EAT_me",
    "path": "eatme/engine.py",
    "revision": "c55d7d1fcd9bf6d0a879f0470e0ea4c2220bb775",
    "url": "https://github.com/E-AI-MODEL/EAT_me/blob/main/eatme/engine.py",
    "license": "No root LICENSE found; no code reused"
  },
  "status": "source-inspected",
  "conditions": "Use explicit manifests for ordered phase or result integration.",
  "limits": "The checked manifest does not authorize actions or prove that the interpretation is correct; upstream path confinement is not established.",
  "related": [],
  "supersedes": []
}
-->

An authored manifest defines the order of records and missing records or validation issues prevent evaluation. A bounded rewrite is evaluated again with trace retained.
