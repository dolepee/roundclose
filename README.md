# RoundClose

**Grant rounds without a payout freeze.**

**[Open RoundClose on Stellar Testnet ↗](https://roundclose.dolepee.com/)** · No wallet or login required.

![RoundClose recorded Stellar Testnet lifecycle: 0.6 clear paid, 0.2 held paid, 0.1 returned, zero remaining](docs/roundclose-overview.svg)

[Source and history provenance](HISTORY-IMPORT.md) · [Judge walkthrough](#judge-walkthrough-about-90-seconds-no-wallet) · [Seven Testnet receipts](#genuine-testnet-proof) · [Local setup](#reproduce-without-a-wallet-or-funds) · [Contract](#contract-and-native-action-code) · [Limits](#what-is-not-claimed)

Designed for small grant programs and committees managing 2–16 multi-recipient awards in a single funding pool. Native XLM and Soroban enforce the committed policy on Stellar without a bridge or custom token. A sponsor locks a grant pool, its recipients and amounts, a per-recipient cap, three reviewer accounts and decision/claim deadlines. The Soroban contract, not a backend custodian, holds and releases the committed funds. After initial funding, the sponsor has no discretionary release, amount or destination changes; eligible calls still need a fee-paying external caller. One disputed award no longer blocks every uncontested award. Two of three designated reviewer accounts can approve or reject the held award; they cannot edit the other committed recipients or amounts.

RoundClose's Soroban contract separates payout eligibility, reviewer decisions and final accounting. Clear claims can be collected independently. Approval enables a separate held claim. Rejection makes only the predetermined capped bonus allocations claimable. An unanswered dispute times out to the sponsor without closing valid clear claims. After the claim cutoff, an external fee-paying caller can close the round and return only the unclaimed committed remainder to the immutable sponsor. This is a grant payment workflow, not an assessment of reviewer fairness or token issuer risk.

**Full Orbit competition window:** 14–29 December 2026. The preserved original development lineage dates from 18–21 December, reviewed public releases from 24 and 26 December, and the completed lifecycle proof from 25–26 December. Only in-window work is submitted for judging. This is a solo project with AI-assisted development and separate automated evidence reviews. 

## Genuine Testnet proof

25–26 December 2026, same approved and closed round SBR7Q. Seven actual transactions, one immutable policy: 0.9 test XLM funded, 0.6 paid while the held award was unresolved, two distinct reviewer accounts approved (zero XLM transfer), then the fixed held recipient received 0.2. Reviewer A relayed both the clear and held claims; neither required a sponsor or recipient signature. After strict claim cutoff 6448351, Reviewer A relayed a 0.1 test XLM refund to the fixed sponsor at ledger 6450523 (application order 23; actual fee 0.0007994 test XLM). The retained public Gateway and Horizon evidence, replayed with the pinned verifier, confirms the recorded post-state at ledger 6450534 is closed, 0.8 paid, 0.1 returned, zero remaining and zero native balance.  The role accounts were operator-controlled, not independent human reviewers.


| Lifecycle step | Testnet ledger | XLM transferred | Receipt |
|:---|---:|---:|:---|
| Deploy the rule | 6,439,087 | — | [Verify ↗](https://horizon-testnet.stellar.org/transactions/d56b8aa642e797609b3111bd0b23e9b02e8ba987b4018c1de60aad087948f718) |
| Commit pool | 6,439,344 | 0.9 | [Verify ↗](https://horizon-testnet.stellar.org/transactions/2271f73482b46039d6f1d48034704b9a035b10db8f9140b4f9133e1abd0427b9) |
| Clear award received | 6,440,013 | 0.6 | [Verify ↗](https://horizon-testnet.stellar.org/transactions/2972d0e402d455013f9720fda4acb7bc8580d4dc344c8cdd7a6f7c48e8340008) |
| Reviewer A approves | 6,440,138 | 0 | [Verify ↗](https://horizon-testnet.stellar.org/transactions/8cef926cb7f8e7bda47c48d73eeba41d5e2e99455552df05cd5c047d1375a1fa) |
| Reviewer B approves | 6,440,744 | 0 | [Verify ↗](https://horizon-testnet.stellar.org/transactions/38f9e25db1572feae5aec7d1889208f3825b12b55cbb35c95f13ae41ecf373d2) |
| Held award received | 6,440,858 | 0.2 | [Verify ↗](https://horizon-testnet.stellar.org/transactions/43cca7373f0bfe0462404910e23a7d02fae3c919e8098b16fb8c4e5d2ec1be64) |
| Close / immutable sponsor refund | 6,450,523 | 0.1 | [Verify ↗](https://horizon-testnet.stellar.org/transactions/0d04b2f870ac6d2491653b9217fb4f7e0e0daac74b1e9e9a627ea8c213839d60) |

**Contract:** `CC7HYETPFLOEH7ARD46Q2CVXA6YLFHSXM4UHED53ISKCAVFBV6QSBR7Q`

**Recorded final state:** ledger 6,450,534; 0.8 paid + 0.1 refunded = 0.9 committed; zero remaining.

The Evidence page presents these same seven official Horizon receipt links. The pinned public RPC receipt bytes and index are in evidence/sbr7q. The local verifier recomputes canonical transaction hashes, signatures, result commitments, native asset transfer events, immutable policy and committed state; the retained four-key state snapshot rechecks the final canonical header, closed state and native balance. No live network read is claimed by the recorded evidence. No private owner approvals or custody artifacts are included.

## Judge walkthrough (about 90 seconds, no wallet)

**Start with Evidence, then Practice. Live inspection is optional.** The default judge flow is recorded Testnet evidence plus browser-local simulation, not a fresh live round. The problem is simple: one disputed recipient should not freeze funds already committed to everyone else. RoundClose locks the rules in Soroban before payment, lets clear recipients claim independently, requires two distinct reviewer accounts to resolve the held award, and sends exactly unclaimed funds back to the immutable sponsor after cutoff.

1. Open **[Evidence](https://roundclose.dolepee.com/evidence/)** and inspect the clear payment, second vote, held payment and close links; all seven public receipts are available for SBR7Q. Confirm **0.9 funded, 0.8 paid, 0.1 refunded, 0 remaining**; clear payout happened before either approval, two separate zero-transfer votes unlocked the held award, and a reviewer relayed the final sponsor refund.
2. Open **[Practice workspace](https://roundclose.dolepee.com/workspace/)**. Validate or replace the 2–16-person fictional roster, choose one held award, lock the simulated policy, claim the clear award, approve twice, claim the held award, advance the fictional ledger and close. Reset to try rejection or timeout. Practice never writes the chain.
3. Optional: open **[Inspect live round](https://roundclose.dolepee.com/inspect/)**, leave the public SBR7Q contract in the field and request one native-XLM state read. The last successful recorded branded-site read was ledger 6451531, 26 December 2026 at 10:35:15 UTC; this is not current state. If the official providers are available and reconcile, observe the closed state and exact matching ledger header. If unavailable, no current result is claimed; recorded receipts remain available independently. The recorded closed-round guard observation at ledger 6456389 (26 December 2026, 17:20 UTC) is separate from the seven receipts: one actual, unsigned duplicate-claim simulation returned `Denied::State` (code 3), with observed entries unchanged and no signature, submission or fee. This is not a current live check or a live rejected-vote proof. A separate actual isolated Chrome browser qualified the same one-shot unsigned check with normal cross-origin access at ledger 6458171 (19:48 UTC), no wallet, fee or submission. On the public inspector, **Run live unsigned guard check** is a fixed SBR7Q-only manual check, one attempt per page visit, no auto retry or transaction export. If the provider refuses access or public entries do not reconcile, use recorded evidence. The isolated browser used a real loopback origin; the production origin has not yet been simulated.

## Reproduce without a wallet or funds

Use Node.js 24 (minimum 22.12.0) and npm. No environment file, API key, wallet, faucet or account is needed for the default product.

    git clone https://github.com/dolepee/roundclose.git
    cd roundclose
    node -e "const [a,b]=process.versions.node.split('.').map(Number); if(a<22||(a===22&&b<12)) { console.error('Node >=22.12.0 required'); process.exit(1) }" && npm ci --ignore-scripts
    npm test
    npm start

Open the printed loopback URL. The local practice form's funding button locks the last validated plan and ignores unsaved edits. Validate first. The public browser-local workspace prevents funding unvalidated changes. Both are simulations.

**Portable settlement report:** from Evidence, download the [JSON](https://roundclose.dolepee.com/reports/sbr7q-reconciliation.json) or [CSV](https://roundclose.dolepee.com/reports/sbr7q-reconciliation.csv) for all three SBR7Q recipients. The report separates entitlement, paid, held eligibility, rejection bonus (zero in this approved round), unclaimed attribution to the sponsor refund, and remaining; each row links to the exact receipt where applicable. The JSON digest identifies the packet but is not a signature. Verify it by re-deriving the packet from the pinned evidence:

    npm run verify:packet -- --verify path/to/sbr7q-reconciliation.json

**One-command optional fresh check** (requires official provider access):

    npm run verify:sbr7q

It replays the pinned recorded receipts and compares seven exact Horizon transaction records (hash, success, ledger, fee, timestamp, source, operation count, envelope and result XDR text digests), then compares a fresh Gateway state whose header is cross-checked with Horizon. Returns MATCH, MISMATCH or UNAVAILABLE; non-MATCH exits nonzero. No retry, signing, wallet or chain write. Historical event/native transfer verification comes from the pinned XDR replay, not from fresh Horizon metadata. The state read is not a cryptographic ledger-entry inclusion proof. Testnet history and provider availability may change; the offline packet remains distinct. A single independent bounded live run on 26 December 2026, 13:58:58–13:59:00 UTC returned seven of seven Horizon receipt matches and state MATCH at ledger 6453975, header `bfe137e4983d693fe221f7002caf8e65bd1d8315a65f3562674783779fc3ffa0`, zero native balance and zero surplus. It used SDK 17.5.0 and native fetch with an existing historical dependency installation (Axios 1.20.0, not the active lockfile's 1.22.0). The exact current lockfile-version installation was separately used for offline tests (SDK 17.5.0, Axios 1.22.0, semver 7.8.6). The live observation is not a promise of future results or a clean-lock live replay.

Tests cover receipt and canonical state replay, deterministic allocation, malformed inputs, immutable policies, approval/rejection/timeout and close, boundary controls and the browser bundle. The final verification passed **67 Node tests, 9 static/browser checks and 19 HTTP walkthrough checks**. Run `npm run build:pages` followed by `npm run test:pages` for the separate static build. See [release verification and alternate runtimes](HISTORY-IMPORT.md#product-qualification-and-alternate-runtimes).

## What is different from a global approval gate?

A conventional *single pooled approval gate* would release zero of the 0.6 test XLM clear award before the second approval. On the same 0.9 test XLM committed pool, actual RoundClose clear payment occurred at ledger 6440013, before either reviewer voted (first at 6440138, second at 6440744). The pinned RPC receipt creation times put the clear payment 10m 25s before the first vote and 1h 00m 55s before the second (731 ledger closes). This is one observed ordering, not a promised speedup or payment-duration benchmark. The clear award was eligible regardless of the eventual held-award decision. That is two thirds of the committed pool already paid while the unrelated dispute remained unresolved. The subsequent 0.2 held claim and 0.1 sponsor refund reconcile to zero. The baseline is an explicit counterfactual rule, not a measured latency or throughput benchmark. A real operator analogue: Gitcoin's [post-round ratification proposal](https://gov.gitcoin.co/t/proposal-remove-ratification-requirement-for-gitcoin-grants-round-results/19068) identified payout delays; feedback led to keeping ratification while pre-ratifying the amounts. Its [GR15 final payout discussion](https://gov.gitcoin.co/t/proposal-ratify-the-results-of-grants-round-15-and-formally-request-the-community-multisig-holders-to-payout-matching-allocations/11593) already describes withholding individual payments pending checks. So selective holds and workflow reform exist; RoundClose is not a claim to fix Gitcoin or replace its eligibility process. Existing [Stellar disbursements](https://stellar.org/solutions/payroll-and-disbursements), [claimable balances](https://developers.stellar.org/docs/build/guides/transactions/claimable-balances), [Trustless Work V2 Testnet](https://www.trustlesswork.com/escrow-times/news-v2-testnet) and [Boundless grants](https://boundless.userjot.com/updates/p/grants-on-boundless) address related jobs, including independent payments and escrow/reviewer workflows. RoundClose is a narrower settlement component: one immutable pooled policy for 2–16 recipients, one disputed award, no discretionary release signature or destination/amount edits after funding, deterministic capped rejection redistribution, and return of only the unclaimed committed remainder. Independent recipient escrows and simple conditional claimable balances can also avoid a global freeze; neither a guaranteed payout-floor advantage nor a measured cost advantage is established. No claim of first or only product, measured cost/throughput advantage, independent human reviewers, or buyer demand is made. Rejection is tested in the local model and harness, not in the completed SBR7Q chain run.

## Contract and native action code

The original Rust contract and native harness are in `baseline/`. The SHA256 of `baseline/src/lib.rs` exactly matches the in-window [18 December source commit](https://github.com/dolepee/roundclose/commit/abb0f5488747f52646f6af54350799b599ad575a). Soroban SDK 25.1.0 and the source/dependency locks are pinned.

The exact retained Testnet WASM (SHA256 `23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2`) passed all five unchanged native Soroban tests in an isolated local ledger. The two separate fresh locked Rust builds (1.96.0 and 1.96.1) also passed five tests each; four pure Rust math tests passed. But the fresh WASM hashes **do not match** the recorded deployed code. A bounded exact-compiler path-remapped retry matched the byte count but not the hash or function/code/data bytes; no further rebuild was attempted. The reason is not established; the tested behavior does not prove general equivalence. [Exact reproduction details and commands](CONTRACT-REPRODUCTION.md).

## What is not claimed

- **Live product boundary:** the public app exposes recorded receipts, practice and a manual native-XLM state inspector, not generic live wallet signing, funding or dispatch. No fresh judge round is required. The historical runner is not a supported public wallet route.
- **State boundary:** the inspector reconciles Gateway-reported accounting and cross-checks a canonical Horizon/RPC header; it does not cryptographically prove ledger-entry inclusion. Uncommitted native surplus is displayed separately, never paid/refunded by the round; no rescue function exists. Provider outages or mismatches withhold the result.
- **Production limits:** the preserved Soroban source emits no dedicated round events (native token transfer events remain available); its coarse Denied errors and constructor-only TTL extension need richer monitoring and lifetime maintenance for production. It is not a production audit or stablecoin/bridge product.
- **People and market:** no reviewer-fairness result, real-world adoption or measured throughput/cost advantage is claimed. The rejection path is verified in offline harness and practice, not in the completed SBR7Q chain run.
- **Build identity:** fresh Rust builds did not reproduce deployed byte identity; the exact retained deployed WASM was tested directly. See the reproduction report above.

Historical timeout and ordinary funding evidence remain linked from [Evidence](https://roundclose.dolepee.com/evidence/) and [source history](HISTORY-IMPORT.md#historical-testnet-material). Testnet history can expire or reset; never use fixture addresses with real funds.

## Genuine source history and release provenance

Full Orbit judging period: 14–29 December 2026. Original source commit: 18 December; imported genuine development lineage: 18–21 December; reviewed public releases: 24 and 26 December; completed SBR7Q lifecycle: 25–26 December. The reviewed import preserves actual source history with privacy redactions, so reconstructed commit IDs differ. [History details, older receipts and release verification](HISTORY-IMPORT.md).
