<!-- metadata
{
  "id": "retrieval-scope-ranking",
  "title": "Scoped retrieval and source family ranking",
  "tags": [
    "retrieval",
    "ranking",
    "scope",
    "deduplication"
  ],
  "capabilities": [
    "contract-drafting",
    "code-generation"
  ],
  "phases": [
    "contract",
    "build"
  ],
  "roles": [],
  "taskKinds": [],
  "source": {
    "repo": "E-AI-MODEL/-rag-eat-starter-kit",
    "path": "src/ragkit/retrieval.py",
    "revision": "14faf71294cfbbf8fdec9c82ec6257563f6d089b",
    "url": "https://github.com/E-AI-MODEL/-rag-eat-starter-kit/blob/main/src/ragkit/retrieval.py",
    "license": "MIT; original paraphrase only"
  },
  "status": "source-inspected",
  "conditions": "Use a bounded corpus with trusted scope metadata and query terms.",
  "limits": "A ranked hit is not evidence that a claim is correct; malformed metadata and copied families must not create independent support.",
  "related": [
    "source-required-response"
  ],
  "supersedes": []
}
-->

Filter authorized source groups before lexical ranking; preserve section and version metadata, require real term overlap and collapse repeated representations of one source family.
