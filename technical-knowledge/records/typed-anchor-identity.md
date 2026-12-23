<!-- metadata
{
  "id": "typed-anchor-identity",
  "title": "Typed anchors preserve identity separately from validation",
  "tags": [
    "identity",
    "reference",
    "provenance",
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
    "provenance-reporter",
    "schema-check",
    "result-integrator",
    "evidence-mapper"
  ],
  "taskKinds": [
    "provenance-report",
    "schema-check",
    "result-integrate",
    "evidence-map"
  ],
  "source": {
    "repo": "E-AI-MODEL/EAT-inline",
    "path": "src/eat_inline.py",
    "revision": "5ab068bb52285b4568cd9225e4ecc13440ba5137",
    "url": "https://github.com/E-AI-MODEL/EAT-inline/blob/main/src/eat_inline.py",
    "license": "Apache-2.0; original paraphrase only"
  },
  "status": "source-inspected",
  "conditions": "Use typed reference tokens and stable locators in traceable outputs.",
  "limits": "A syntactically valid reference does not establish that the intended entity is correct.",
  "related": [],
  "supersedes": []
}
-->

Explicit typed text references retain the original value and offsets. Keep parsing, reference resolution and factual validation separate.
