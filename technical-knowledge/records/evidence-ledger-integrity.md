<!-- metadata
{
  "id": "evidence-ledger-integrity",
  "title": "Evidence ledger scope and fingerprint deduplication",
  "tags": [
    "evidence",
    "ledger",
    "hash",
    "provenance",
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
  "roles": [
    "provenance-reporter",
    "result-integrator",
    "evidence-mapper",
    "source-deduplicator"
  ],
  "taskKinds": [
    "provenance-report",
    "result-integrate",
    "evidence-map",
    "source-dedupe"
  ],
  "source": {
    "repo": "E-AI-MODEL/NGBSE20.3",
    "path": "ngbse/ledger.py",
    "revision": "9a6b9a43e5644d34d9dd4206e8bc0f066453f0a7",
    "url": "https://github.com/E-AI-MODEL/NGBSE20.3/blob/main/ngbse/ledger.py",
    "license": "No root LICENSE found; no code reused"
  },
  "status": "source-inspected",
  "conditions": "Use stable observation identity, known scope and explicit provenance.",
  "limits": "Hashes establish recorded integrity, not truth; repeated records are not additional independent observations.",
  "related": [],
  "supersedes": []
}
-->

Append and replay typed evidence events with canonical hashes, scope checks and fingerprint deduplication. Keep fixture observations outside a live observation scope.
