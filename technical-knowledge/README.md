# Technical knowledge memory

The Markdown records in [records](records/) are the canonical sources. Each has a JSON metadata header and a short original description. The generated index is a reproducible runtime artifact, not another place to edit. It records the exact SHA-256 of every Markdown file and the index. Source identity is a Git blob SHA, or an explicitly identified workflow run, not a claim that the current upstream branch is unchanged. Upstream code is not copied. Private repositories and private skill text are not included.

Search without an API, model, paid services or network:

```bash
node scripts/technical-knowledge.ts search "schema integer range" build schema-check
node scripts/technical-knowledge.ts search "source-required-response"
node scripts/technical-knowledge.ts check
```

Optional positional filters after the query are phase, role, task kind and capability. An empty metadata array means a general pattern applicable across that filter; a nonempty array requires an exact match. The local search uses exact record IDs, weighted terms, BM25-style scoring and bounded single-edit spelling matches. Zero-overlap results are not suggestions. Multiple representations of one source family cannot fill the results. Only source-inspected, compatible, current records enter model context; candidate, stale, disputed and superseded records retain a visible exclusion reason. Source-inspected describes inspection of pinned content, not independent validation or proof of effect. Refresh upstream sources explicitly; mark stale or disputed records rather than silently replacing them.

## Actual use

The autonomous build entry point retrieves advice for its selected assignment before drafting a contract and before model code writing. Only the contract drafter receives it. The code writer does not: measured on 2026-12-23, an unrelated note made a build fail five times out of five that passed five out of five without it ([proposal 0004](../proposals/0004-larger-build-models.md)). The build still records which notes were found. The drafter receives only bounded cited observations, conditions and limits, not retrieved code, expected answers or permissions. The independent second implementation does not receive notes either. Fixed-recipe builds record scoped advice but do not modify their trusted recipe or priority policy. Both flows retain selected IDs, exact source and record digests, index digest, filters, scores and rejected candidate reasons in their existing run output. Candidate lessons are visible in search but are never supplied as instructions. No case is approved, activated or given authority by retrieval.

The index is checked against the Markdown in runtime and CI tests. To add or revise a record, use a unique ID, public source URL and pinned revision/digest, describe scope and limitations, and preserve relationships. Regenerate with `node scripts/technical-knowledge.ts write` and review the diff. Change source status when an observation becomes stale or disputed; use supersedes to link a reviewed replacement. No automated learning or external refresh is implied by retrieval.

Public source patterns include RAG EAT, EAT-inline, EAT_me, NGBSE, EAINeSy, the earlier public Door0101 repository, archived Shadowseed Pro and EAIwork. Their licenses and evidence boundaries are recorded individually. The current EAT and Door010 sources were not used because they are private. The phase-integrator refusal lesson is explicitly an unreviewed candidate from one workflow run, not a validated causal correction.
