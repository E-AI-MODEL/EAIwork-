# Proposal 0004: larger build models, and when main follows
- Status: draft; the owner asked on 2026-12-23 to fix the findings, merging confirms it
- Affects: operations / CI / docs. Not the evidence core, spec, schema or packs.

## Problem

1. No new worker passed in the seven rounds after the first. The tester model (`gemma3:4b`) returned the same wrong code after every hint, so most builds stopped before the writer started.
2. The first real round with larger models still failed: the writer was also given technical notes, here about ranking search results, and then left out a condition.
3. `main` followed the worker branch only when the set of workers changed. Its README kept saying "not used yet" about workers in daily use.

## Proposal

1. Writer `qwen2.5-coder:7b` (already pinned as the contract drafter) and tester `gemma3:12b`. Still two families, local, free and pinned by full digest. A retry shows an author its own previous code and which output field was wrong, for the contract's open examples only. Neither author sees the other's code, and the writer still hears only how many hidden cases failed.
2. The code writer no longer receives the technical notes. They are still looked up and recorded, and the contract drafter still gets them.
3. The daily promotion also runs when a catalogue role changes status. A longer list of receipts alone is still no reason.

Unchanged: the gate and its refused set, three attempts, three repairs, three new workers and one promotion a day, permissions and the switch.

## Evidence (link bibliography ids, or say "untested")

Measured on GitHub Actions on 2026-12-23, from branch `trial/tester-measurement`: the six seed contracts and four contracts written for this measurement, three rounds each. Fixed reference answers, never shown to a model, judged each finished worker on 48 generated inputs.

| Writer / tester | Retry feedback | Built | Built but wrong | Run |
| --- | --- | --- | --- | --- |
| 3b / 4b, seeds only | as before | 7 of 18 | 0 | 51422573495 |
| 3b / 4b, 7 contracts | as before | 6 of 21 | 0 | 51424606440 |
| 3b / 12b, 7 contracts | as before | 9 of 21 | 0 | 51424606440 |
| 7b / 12b, 10 contracts | as before | 23 of 30 | 0 | 51426454728 |
| **7b / 12b, 10 contracts** | **own code, wrong field** | **26 of 30** | **0** | 51429524673 |

Notes for the writer, same models and feedback, five rounds each (run 51437478223):

| Contract | With notes | Without |
| --- | --- | --- |
| requirements-analyst | 0 of 5 | 5 of 5 |
| h-unknown-links | 4 of 5 | 5 of 5 |

Two other ideas did not do better and were left out: asking for steps first (tried with the small models only) and adding general code building blocks (23 of 28 with the large models). `kim-2025`: models can share errors, so agreement of two models stays a test and not proof.

## Conformance vectors this adds or changes

None. The gate and its 40 refused candidates are untouched.

## Risks

- Small sample. The three rounds per contract are not independent: the first attempt uses temperature 0. Small models also gave different first answers on different runners.
- `goal-reviewer` still fails every time.
- Writer and contract drafter are now the same model. This matters only for drafted contracts, which stay in the trial.
- The models take more memory and download time. Only one is loaded at a time; one measuring job was stopped by its runner before that setting.
