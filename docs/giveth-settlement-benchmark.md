# A real Stellar grant-settlement benchmark

[Back to RoundClose](../README.md)

A settlement tool should reproduce a real distribution problem, not only a synthetic payout scenario.

## Published 2025 case

The [Stellar Community Launch QF Round — Giveth's September 23 and October 21, 2025 posts](https://forum.giveth.io/t/stellar-community-launch-qf-round-results-wrap-up-august-19-september-2-2025/2095) documents an SDF-funded 50,000 USDGLO matching pool, 28 eligible projects and a 10% per-project cap. One allocation was later removed because the reported event did not align with the round's goals. The other eligible awards increased. Published notes also describe two missing trustlines and payout address updates.

The organizer's [linked matching results sheet, tab 1290621195](https://docs.google.com/spreadsheets/d/1g4K8FuyxZep5yx3ydhZ8cQSZ0bkoiEeBvodD9pLH8hA/edit?gid=1290621195) contains 16 positive original award rows (2–17) totaling exactly 50,000 USDGLO. The other 12 eligible rows (18–29) have zero matching. Sheet row 14 (benchmark slot 13) had an original amount of 1,414.69 and updated amount of zero. Source columns used: G original matching, H updated matching, I additional matching.

## Compare with the archived RoundClose settlement

RoundClose's [18 December 2026 historical Testnet fixture](../evidence/rcusd-dec18/proof.json) uses a self-issued RCUSD test asset, not Giveth's real USDGLO nor official USDC. It contains precisely those 16 positive original awards, scaled down 1:1,000, a 50 test RCUSD pool, a 5 RCUSD cap and disputed slot 13 with 1.41469 RCUSD. Slots are numbered in original sheet row order. Names, addresses and other personal or project fields are deliberately not reproduced here.

- Divide source amounts by 1,000 to obtain test RCUSD, and multiply by 10^7 for integer test units. Inversely, divide each recorded integer by 10,000 for the comparison in source units.
- Compare all 16 base allocations exactly with source column G.
- Compare the 12 positive archived credit amounts, multiplied back to source units and rounded half up to two decimals, with column I. Three capped slots have no credit; the removed slot receives none.
- Compare each retained final allocation (base plus the exact scaled credit, rounded half up to two decimals; zero for removed slot) to source column H. Four display differences remain, each one cent. The cause is not established; displayed spreadsheet fields may have been rounded independently, but the underlying source precision is unknown.

| Slot | Source row | Source base (G) | Source additional (I) | Scaled recorded credit, 2dp | Source final (H) | Scaled recorded final, 2dp | Difference |
|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 2 | 5,000.00 | 0.00 | 0.00 | 5,000.00 | 5,000.00 | same |
| 2 | 3 | 5,000.00 | 0.00 | 0.00 | 5,000.00 | 5,000.00 | same |
| 3 | 4 | 5,000.00 | 0.00 | 0.00 | 5,000.00 | 5,000.00 | same |
| 4 | 5 | 4,987.93 | 12.07 | 12.07 | 5,000.00 | 5,000.00 | same |
| 5 | 6 | 4,548.00 | 223.07 | 223.07 | 4,771.08 | 4,771.07 | 1¢ |
| 6 | 7 | 4,491.83 | 220.31 | 220.31 | 4,712.14 | 4,712.14 | same |
| 7 | 8 | 4,285.66 | 210.20 | 210.20 | 4,495.86 | 4,495.86 | same |
| 8 | 9 | 4,063.86 | 199.32 | 199.32 | 4,263.18 | 4,263.18 | same |
| 9 | 10 | 2,464.61 | 120.88 | 120.88 | 2,585.49 | 2,585.49 | same |
| 10 | 11 | 1,850.16 | 90.75 | 90.75 | 1,940.90 | 1,940.91 | 1¢ |
| 11 | 12 | 1,645.25 | 80.69 | 80.69 | 1,725.94 | 1,725.94 | same |
| 12 | 13 | 1,492.64 | 73.21 | 73.21 | 1,565.85 | 1,565.85 | same |
| 13 | 14 | 1,414.69 | 0.00 | 0.00 | 0.00 | 0.00 | same |
| 14 | 15 | 1,312.88 | 64.39 | 64.39 | 1,377.28 | 1,377.27 | 1¢ |
| 15 | 16 | 1,286.84 | 63.12 | 63.12 | 1,349.96 | 1,349.96 | same |
| 16 | 17 | 1,155.65 | 56.68 | 56.68 | 1,212.32 | 1,212.33 | 1¢ |

**Result:** 16 of 16 original positive amounts match exactly; all 12 positive redistribution credits match at source display precision. Three already-capped recipients get zero bonus and one reaches the cap. The held share is entirely redistributed in the archive. Exact recorded payments sum to 50 test RCUSD, while four displayed final values differ from the external sheet by 0.01 USDGLO. The comparison does not silently force those four final values to agree.

This is a retrospective comparison of public source amounts with the existing December 18 archive, performed 28 December 2026. It does not claim a new live transaction run or access to hidden spreadsheet formulas. The [archive's documented checks](../evidence/rcusd-dec18/README.md) report 38 successful original receipts and a December 26 supplemental independent signed-envelope check matching 28 of 32 targeted receipts (14 clear payments, both rejection decisions and all 12 credits; 4 unavailable). There is no separate close proof or current-state guarantee for this RCUSD exhibit.

From the repository root, reproduce the archived arithmetic (Python 3 standard library, offline):

```sh
cd evidence/rcusd-dec18
python3 -B verify.py proof.json
python3 -B verify-capped.py proof.json
```

These commands check the pinned archive and capped allocation arithmetic; they do not fetch the public Giveth sheet or prove its provenance. The columns above allow an independent source comparison.

## Counterfactual cap comparison before funding

The published case's cap was 10%. A committee could instead ask what a hypothetical 11% cap would have meant before approving the rule. For a controlled comparison, use the same 16 positive base amounts, original row order and removed allocation (slot 13), with fictional recipients. Scale the amounts by 1:1,000 into a 50-unit **practice pool**, not real USDGLO or a live token. The held amount is 1.41469 practice units and the eligible clear principal is 48.58531. Only the cap changes, from 5 to 5.5 practice units.

If the hold is rejected:

| Rejection allocation | Cap 5 (10%) | Hypothetical cap 5.5 (11%) | Difference |
|---|---:|---:|---:|
| Bonus to the four largest awards (slots 1–4) | 0.01207 | 0.5820014 | +0.5699314 |
| Bonus to the other eleven clear awards (slots 5–12 and 14–16) | 1.40262 | 0.8326886 | -0.5699314 |
| Held slot 13 | 0 | 0 | unchanged |
| Total eligible including bases | 50 | 50 | unchanged |

The cap change reallocates **0.5699314 practice units**, approximately **40.29% of the disputed amount** (0.5699314 divided by 1.41469), between the clear recipients. This is not 40.29% of the whole pool, a reduction in actual payments or a cost saving. All 15 clear awards receive different bonuses: 4 increase and 11 decrease. No clear award loses its original base. For example, award 4's total eligible amount changes from 5 to 5.1331668, while its original 4.98793 remains the same. The two plans agree on who can receive the original awards. They differ on the rejection bonuses.

If reviewers approve, slot 13 can claim the original 1.41469, clear awards are unchanged and neither cap changes that branch. Two matching votes determine a branch but transfer no pool funds; real network fees are separate. If the hold remains unresolved after the decision cutoff, a separate timeout call can refund 1.41469 to the fixed sponsor; a separate close after the claim cutoff refunds the still-unclaimed committed balance. Neither action is automatic.

Try the same comparison in [Workspace](https://roundclose.dolepee.com/workspace/): open **Compare caps before funding**, choose **Load 2025 Giveth illustration**, then **Compare caps**. The figures are exact in the example's ten-millionths of a practice unit; they do not establish on-chain decimal metadata for the fictional asset. With unverified asset precision, use exact integer base units instead of claiming a token-denominated balance. Both sets of 16 bonus amounts were independently checked against the published Rust allocation source and the local practice model. This is an offline counterfactual, not a Giveth policy change, new live rejection, verified official USDC transfer or evidence of customer adoption. The 10% historical source and original RCUSD archive above remain unchanged; we do not claim that the underlying Giveth formulas used the same precision.

## Scope and commercial relevance

The [2026 Stellar Community Growth round — October 13 and 14 public forum](https://forum.giveth.io/t/stellar-community-growth-qf-round-results-september-21-october-4-2026/2292) documents a $50,000-of-XLM matching pool, 69 projects, 43 receiving matching, an 8% cap, four projects disqualified from matching and payout address/memo checks. It confirms the decision and settlement pattern is real and recurrent. That larger round is **outside** RoundClose's current limit of 16 participants and one held award. We do not imply that splitting it into smaller pools would preserve the same global cap or redistribution outcome.

The plausible initial user is a small grant committee with an already-determined roster, award schedule, fixed cap, one contested award and known receiving accounts. The workflow does not calculate COCM or quadratic funding, decide eligibility, validate reviewer fairness or replace a grant platform. The sources do not establish a customer relationship, participation by actual Giveth recipients, adoption, integration, partnership, endorsement, or measured speed and cost advantage. No real matching funds have been handled by RoundClose.

See [recipient readiness and operational constraints](organizer-readiness.md) and the [comparison with existing Stellar payout tools](../DETAILS.md#documented-comparator--same-terms-different-controls).
