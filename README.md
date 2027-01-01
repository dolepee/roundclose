# RoundClose

**[0.6 test XLM was paid before either reviewer voted.](https://roundclose.dolepee.com/evidence/#receipt-clear)**

RoundClose lets small grant committees and sponsors pay fixed awards on Stellar while reviewers resolve a dispute over one award. Before funding, they lock the cap on each recipient’s total and the refund address. After rejection, other recipients can claim bonuses up to that cap. At close, unclaimed funds can go only to the original sponsor.

**Run it in your browser.** Open the [practice workspace](https://roundclose.dolepee.com/workspace/) and use the example roster. No wallet is needed. To run locally with Node.js, use `npm ci --ignore-scripts` and `npm start` in the [source checkout](#reproduce-without-a-wallet-or-funds).

In the **historical SBR7Q** round, the [payment at ledger 6,440,013](https://roundclose.dolepee.com/evidence/#receipt-clear) came **10m 25s** before [Reviewer A at 6,440,138](https://roundclose.dolepee.com/evidence/#receipt-reviewer-a) and **1h 00m 55s** (731 ledgers, 3,655 seconds) before [Reviewer B at 6,440,744](https://roundclose.dolepee.com/evidence/#receipt-reviewer-b). This is an observed interval, not a demonstrated time saving against another process.

[Open RoundClose](https://roundclose.dolepee.com/) · [Run a Testnet round](https://roundclose.dolepee.com/round/) · [Practice a round](https://roundclose.dolepee.com/workspace/) · [Inspect an award](https://roundclose.dolepee.com/award/) · [Check Testnet evidence](https://roundclose.dolepee.com/evidence/)

## Try it without a wallet

Start with the user path you need. No account, faucet, credentials or money is needed.

| I am a… | First action |
|---|---|
| Organizer / sponsor | [Practice workspace](https://roundclose.dolepee.com/workspace/): load or enter a 2–16 recipient roster, select one held award, validate and simulate funding. |
| Recipient | [Inspect round](https://roundclose.dolepee.com/inspect/): open a recorded example, see individual award accounting or enter a compatible public Testnet contract for a fresh read. |
| Reviewer | [Check my role](https://roundclose.dolepee.com/policy/#open-plan): compare an intended policy with a separately obtained observation; in Practice, rehearse matching approval/rejection votes. |

**Before you fund (browser practice only):** Open the [hosted Workspace](https://roundclose.dolepee.com/workspace/), choose **Compare caps before funding** and compare the validated plan with an alternate per-recipient cap. See which clear recipients would receive larger or smaller rejection bonuses, what remains unchanged on approval, and what can return to the sponsor on timeout. Preview leaves the original plan unchanged. Read the [public-data practice example](docs/giveth-settlement-benchmark.md#counterfactual-cap-comparison-before-funding) and the [policy comparison guide](DETAILS.md#compare-caps-before-funding).

**60-second starting path:** Open Workspace, use the example roster, validate and simulate funding. Pay one clear award; see that the held award is still pending. Cast approvals from two different reviewer slots, then collect the held award. This is an illustrative browser-local simulation, not a transaction or a timed performance benchmark. Compare this with [SBWD on Testnet](https://roundclose.dolepee.com/evidence/sbwd/).

## Run a three-recipient Testnet round

**Before starting:** this is a separate, narrowly scoped live Testnet workflow, not the 2–16-recipient practice planner. Install the Varial browser extension using [Stellar's official Testnet wallet guide](https://developers.stellar.org/docs/build/guides/freighter/connect-testnet). Use seven distinct, existing Testnet accounts with sufficient test XLM for their assigned roles; the sponsor needs the pool plus fees. The official guide explains free Testnet funding through Friendbot. Use dedicated test accounts, not real funds or sample addresses. Never enter a secret key or recovery phrase in RoundClose.

1. In **Workspace**, expand **Role addresses, asset and ledger cutoffs**. Enter the sponsor, three reviewers and three recipients; choose **Use native test XLM**, hold recipient 2, and **Validate and update draft**. Under **Save or reopen a practice plan**, select **Download plan JSON**.
2. Open the [canonical round page](https://roundclose.dolepee.com/round/) directly in a visible top-level tab without a query or fragment. Open the plan and choose a review method. For a preset, also choose the two claim fee payers. Select **Review plan**, then **Check Testnet deadlines**. Apply dates only if they fit. Agree on the resulting policy digest before assigning an address.
3. Follow the matching setup below. Assigning an address is local. Creation and funding each need a separate sponsor transaction.

| Review method | Before the first wallet action | What to share separately from the file |
|---|---|---|
| Approval or either Reject preset | **Make a round file**, **Save in this browser**, then **Download round file**. | Full contract address, policy digest before creation, and sequence code for rejection. |
| [Independent review](docs/independent-review.md) | Keep the plan and policy. **Assign a contract address**, **Save in this browser**, then **Check Testnet state** and select creation. The first round file is available only after the creation receipt and state match. | Full contract address, policy digest and round identity at every handoff. |
| [Committee review](DETAILS.md#committee-review) · new rounds, tested in a private Testnet preview | Save the plan and policy. Follow the same creation and confirmation steps as Independent review. Each reviewer can take the next eligible action. | Full contract address, policy digest and round identity at every handoff. Use a reader with Committee review support. |

**Allow for fees.** The default review limit is 0.1 test XLM. Creation exceeded it in [all three recorded public-site rounds](DETAILS.md#recorded-network-fees). Only creation allows a higher limit, up to 1.5 test XLM. Always review the new estimate.

For each step the fee payer selects **Check Varial access**, connects only if willing to share their address, then selects **Get unsigned estimate**. Check the exact fee and terms before **Review and sign in Varial**. **Send once** is a separate decision. Check the original receipt and state, then **Download round file** for the next person. If the reply is missing, recover the original saved round and look up its exact hash. Do not send again.

**Which sequence fits your round?** The recorded approval pays recipients 1 and 2. The fixed rejection presets pay both clear awards before voting. Two rejections unlock capped bonuses for recipients 1 and 3. If both collect, closing transfers nothing. If the first bonus remains unclaimed, closing returns it to the sponsor. JDBS records the sequence with one bonus claimed. The fixed nine-step preset with both bonuses claimed has offline coverage only. [Compare the amounts and claim order](DETAILS.md#rejection-sequences).

In these preset guides, a different vote, an extra claim or a state mismatch stops the guide. Confirm the contract address separately at handoff. For rejection, also compare the sequence code through a separate channel. The [organizer checklist](docs/organizer-readiness.md) and [wallet guide](DETAILS.md#three-recipient-wallet-workflow) explain the requirements. Only the canonical round page offers transaction actions. The public address check on the policy page is separate.

**Missed a preset vote or claim?** Resolve any pending transaction first. After the claim cutoff, [check the balance and review closing the round](DETAILS.md#missed-preset-steps). Only the original sponsor can receive the remainder.

**Need a different reviewer order or a single rejection bonus?** Choose **Committee review** for a new plan. Any reviewer can vote first, relay a payment or close after the claim cutoff. Every transfer still needs its own claim and goes to the fixed recipient. The guide skips zero bonuses.

**When reviewers might disagree.** Choose **Independent review** for a new plan. A votes first, then B. C votes only on a tie. Leaving without voting keeps the same reviewer next. Confirm before funding that A can relay every claim and close the round. [O3E3](https://roundclose.dolepee.com/evidence/o3e3/) used this mode on Testnet. One operator used four accounts in a single browser profile. Existing round files keep their original guide.

One operator controlled the sponsor and both voting accounts in SBWD and [JDBS](https://github.com/dolepee/roundclose/commit/106b88a1b66f297d21b70cf54a7aa8d56ee3c398). Reviewer A paid the claim fees. No recipient signed a claim. The [earlier 3GRY settlement](https://roundclose.dolepee.com/evidence/3gry/) used a separate private interface. [SBWD](https://roundclose.dolepee.com/evidence/sbwd/) used the [published version of the page](https://github.com/dolepee/roundclose/tree/2d94e4cdc4216579b9d6f4c8f86b4589229a1105).

## Why use one pool?

| Outcome | Contract behavior after funding |
|---|---|
| Clear award | An eligible claim can be relayed independently of the held award's votes; destination and amount remain fixed. |
| Two matching approvals | The held recipient becomes eligible to receive the fixed amount in a separate claim. |
| Two matching rejections | The disputed amount can be claimed only as precomputed capped proportional bonuses to eligible clear recipients. |
| Timeouts | A separate call after the decision cutoff can refund the unresolved hold; after the claim cutoff a close call refunds the unclaimed committed amount to the fixed sponsor. |

No service is scheduled to call the contract automatically, and people decide disputes. The scope is **one hold in a 2–16-recipient round**, not fundraising, eligibility discovery, KYC, or complete quadratic-funding computation. The [technical guide](DETAILS.md#why-use-one-pool) explains native Stellar Asset Contract settlement, deterministic rounding and exact ledger boundaries. The cap comparison is a local calculation. It cannot change a funded contract.

What differentiates this from ordinary payment batches, claimable balances or milestone escrow is the **fixed post-funding decision branch** and predetermined fallback recipient, not the ability simply to pay clear awards early. The [documented comparison](DETAILS.md#documented-comparator--same-terms-different-controls) includes Stellar Disbursement Platform (which is stronger at bulk onboarding and operations), multisig, claimable balances and Trustless Work. No savings, market adoption or performance advantage is asserted.

## Genuine Testnet proof

**[Rejection on the public site · JDBS](https://roundclose.dolepee.com/evidence/jdbs/)** · Both clear recipients collected before either vote. Reviewers rejected the 0.3 test XLM hold. The 0.5 cap assigned 0.1 to DJBF and 0.2 to RTIM, which [collected its bonus](https://horizon-testnet.stellar.org/transactions/1a809b9c4859cf9a66ebc71519d3084f10072091325dfd4d36f232098cd1e150). After the cutoff the remaining 0.1 returned to the sponsor. [Transaction index](evidence/jdbs/receipt-index.json) · [Saved state](evidence/jdbs/after-close.json).

**[Approval on the public site · SBWD](https://roundclose.dolepee.com/evidence/sbwd/)** · One sponsor locked 0.9 test XLM. The first recipient received 0.4 before either vote. The votes moved no funds. The second recipient received 0.3 in a separate claim. After the cutoff, the contract returned the unclaimed 0.2 to the sponsor. The pool ended at zero. [Transaction index](evidence/sbwd/receipt-index.json) · [Saved state](evidence/sbwd/after-close.json).

**Real-world benchmark:** A 2025 Stellar-funded, 50,000 USDGLO matching round had a removed allocation and capped redistribution. Our archived, anonymized 1:1,000 RCUSD Testnet example matches all **16/16** positive published awards and **12/12** displayed redistribution credits, with four one-cent final-total differences. [Source-linked comparison and limitations](docs/giveth-settlement-benchmark.md). The benchmark does not establish involvement of the original Giveth recipients or funds.

| Exhibit | What the retained records support |
|---|---|
| **[O3E3 · Split vote](https://roundclose.dolepee.com/evidence/o3e3/)** | 10 transactions. During a 1–1 tie, clear recipients received 0.6 test XLM. C’s rejection unlocked two bonuses. Both were paid. [A closed the empty pool at ledger 6,518,036](https://horizon-testnet.stellar.org/transactions/ac32352b9a3d2884e4474d1ac584bbc3dad2c4c81f43adccebeb0a014f09f586). [Saved state](evidence/o3e3/after-close.json) · [Check the vote and both claims](DETAILS.md#check-a-split-vote). |
| **[JDBS · Public browser](https://roundclose.dolepee.com/evidence/jdbs/)** | 8 transactions on 29 Dec. Two votes moved zero. A third claim paid RTIM a 0.2 bonus. The [close at ledger 6,508,258](https://horizon-testnet.stellar.org/transactions/a06aedaa0e8140bb1da14a78dba35c098ad17c4d3698e3d66cd2134c15ebefdf) returned the unclaimed 0.1 to NO2R. The [later report](evidence/jdbs/after-close.json) shows zero remaining. [Check the cap](DETAILS.md#check-the-rejection-and-bonus). |
| **[SBWD · Public browser](https://roundclose.dolepee.com/evidence/sbwd/)** | Seven transactions with Varial on 28–29 Dec. Recipients received 0.7. The [close at ledger 6,499,623](https://horizon-testnet.stellar.org/transactions/2c056da486a1a4ff74c50e96df276861caca1f7a939e755f4f64055287dec115) returned 0.2 to the sponsor. The [state at ledger 6,499,625](evidence/sbwd/after-close.json) shows zero remaining. [How to check](DETAILS.md#check-the-public-round). |
| **[3GRY, 28 Dec](https://roundclose.dolepee.com/evidence/3gry/)** | Seven actual receipts; 0.4 clear + 0.3 approved paid, 0.2 unclaimed refunded; final recorded ledger 6,490,884. [Index](evidence/3gry/receipt-index.json), [policy](evidence/3gry/intended-policy.json) and [dated Horizon check](evidence/3gry/HORIZON-READBACK-20261228.md). |
| [SBR7Q, 25–26 Dec](https://roundclose.dolepee.com/evidence/) | Seven actual receipts; 0.6 clear + 0.2 approved paid; 0.1 unclaimed refunded; zero remaining. See [receipt details](DETAILS.md#genuine-testnet-proof) and [index](evidence/sbr7q/index.json). |
| [RCUSD, 18 Dec](evidence/rcusd-dec18/README.md) | 15 clear claims before rejection, 12 bonus payments, 50 self-issued test RCUSD exhausted. Original archive reported 38 successful receipts; supplemental check verified 28 of 32 targeted signed envelopes. Separate close proof and current state are not established. [Dated payment-effect readback](evidence/rcusd-dec18/HORIZON-READBACK-20261228.md). |
| [Native XLM timeout, 22 Dec](HISTORY-IMPORT.md#historical-testnet-material) | Recorded clear payout of 0.6 and sponsor refund of 0.3; expired/closed state observed, no held payment. |

In O3E3, JDBS and each approval record the sponsor signed creation and funding. Reviewer accounts signed the subsequent transactions. These records establish neither control of recipient wallets nor participation by independent human reviewers.

**Closed-round guard.** On 29 December 2026 at 13:09 UTC, the [production inspector](https://roundclose.dolepee.com/inspect/) returned the expected State refusal (code 3) for a duplicate SBR7Q claim. A single click on **Run live unsigned guard check** in signed-out Chrome produced a pre-check, simulation and post-check at ledger 6,505,217. The observed entries stayed unchanged. No wallet, signature, submission or fee was involved.

**Fees in test XLM** · O3E3 used 0.2896057 across 10 transactions. JDBS used 0.3051572 across 8 transactions. SBWD used 0.2212156 across 7 transactions. The two earlier seven-transaction rounds used 0.0656879 (SBR7Q) and 1.1819836 (3GRY). These totals cover contract creation through close for the five native XLM rounds. They exclude the earlier contract code upload and account setup. The 3GRY creation fee alone was 1.1633212 test XLM, more than the 0.9 pool. The receipts do not explain why it was higher. [Fee breakdown and limits](DETAILS.md#recorded-network-fees).

## Reproduce without a wallet or funds

Node.js 24 recommended (minimum 22.12.0) and npm. From a fresh checkout:

```sh
git clone https://github.com/dolepee/roundclose.git
cd roundclose
npm ci --ignore-scripts
npm run verify:contract-source
npm test
node --require ./qa/Loopback-Only.cjs --test qa/observation-cutoff-boundary.test.cjs
node --require ./qa/Loopback-Only.cjs --test evidence/3gry/verify-horizon-observations.test.cjs qa/lane-c-practice-ux.test.cjs qa/cycle1-product-ux.test.cjs
npm run build:pages
npm run test:pages
```

Use a fresh checkout because the static build refuses to overwrite an existing output directory. These checks require installed dependencies and run without a wallet or fresh ledger access. The [29 December 2026 product release check, run #12](https://github.com/dolepee/roundclose/actions/runs/52587096980) for [`e89bbaa`](https://github.com/dolepee/roundclose/commit/e89bbaa0f6789554cc089e929a677fc3a660c04e) passed **368 tests** across four groups (291 application, 5 cutoff, 16 historical and practice, 56 Pages). The contract source checks and a fresh site build also passed. [Latest runs](https://github.com/dolepee/roundclose/actions/workflows/offline-checks.yml) · [Test coverage](DETAILS.md#test-coverage).

To start the separate local interface, run `npm start` and open the printed loopback URL; stop it with Ctrl+C when done. The default local HTTP interface does not include the cap comparison, which is part of the hosted/static browser Workspace. Local and preview origins allow file review and offline tests. They cannot use the live Testnet wallet controls.

For the dated retained Horizon observations, run `node evidence/3gry/verify-horizon-observations.cjs`. This is an offline check of the selected historical public records, not a fresh provider read. See the [3GRY](evidence/3gry/HORIZON-READBACK-20261228.md) and [RCUSD](evidence/rcusd-dec18/HORIZON-READBACK-20261228.md) companions for scope and limitations.

For the archived SBR7Q proof, run `npm run verify:packet -- --verify path/to/sbr7q-reconciliation.json` on the [downloaded reconciliation JSON](https://roundclose.dolepee.com/reports/sbr7q-reconciliation.json). A separate `npm run verify:sbr7q` requests read-only official provider records and can return UNAVAILABLE. [Offline and fresh-check instructions](DETAILS.md#optional-provider-check).

## Contract and native action code

- [Detailed product and verification guide](DETAILS.md): complete workflows, receipt table, policy checks, manual inspection, proof boundaries and commands.
- The [Soroban source](baseline/src/lib.rs) reproduced all 26,671 recorded WASM bytes with a pinned Linux build. The fresh module passed five local host tests. Earlier Mac builds differed. [Results and limits](CONTRACT-REPRODUCTION.md) · [Repeat the comparison](tools/reproduce-observed/README.md).
- [Real grant benchmark](docs/giveth-settlement-benchmark.md) and [organizer readiness](docs/organizer-readiness.md): source-backed use case, suitability boundaries and operational risks.
- [Genuine development history](HISTORY-IMPORT.md): imported and sanitized actual source history; reconstructed commit IDs differ.

## What is not claimed

This is a Testnet product. Practice never writes to the chain. State reports reconcile provider observations and headers but do not prove ledger-entry inclusion. Public role verification is a short-lived key/message check, not a claim of entitlement or independent human control. Testnet reliability, production-grade lifetime maintenance, official USDC settlement, production audit, throughput/cost advantage and adoption are not demonstrated. See [full evidence and product limits](DETAILS.md#what-is-not-claimed).

Solo project built with AI assistance and separate automated evidence reviews. [RoundClose development history](HISTORY-IMPORT.md) starts on 18 December 2026. The [Full Orbit submission window](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) runs from 14 December 2026 to 1 January 2027 at 17:00 UTC after the extension. [MIT license](LICENSE).
