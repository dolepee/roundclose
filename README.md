# RoundClose

**One disputed grant should not freeze everyone else's payment.**

RoundClose is a Stellar settlement workspace for small grant committees and their recipients. An organizer commits the roster, award amounts, per-recipient cap, review quorum and refund rules before funding. Clear recipients can collect while the disputed award awaits review; the contract fixes exactly where the disputed portion can go.

[Open RoundClose](https://roundclose.dolepee.com/) · [Run a Testnet round](https://roundclose.dolepee.com/round/) · [Practice a round](https://roundclose.dolepee.com/workspace/) · [Inspect an award](https://roundclose.dolepee.com/award/) · [Verify recorded receipts](https://roundclose.dolepee.com/evidence/3gry/)

**Latest verified settlement (28 December, Stellar Testnet):** 0.9 XLM committed, 0.4 paid before any review vote, 0.3 paid after two matching approvals, 0.2 refunded to the original sponsor after the claim cutoff. Zero committed remainder. [Seven receipt references](evidence/3gry/receipt-index.json) · [Recorded final state](evidence/3gry/after-close.json) · [Dated independent Horizon readback](evidence/3gry/HORIZON-READBACK-20261228.md).

**Real-world benchmark:** A 2025 Stellar-funded, 50,000 USDGLO matching round had a removed allocation and capped redistribution. Our archived, anonymized 1:1,000 RCUSD Testnet example matches all **16/16** positive published awards and **12/12** displayed redistribution credits, with four one-cent final-total differences. [Source-linked comparison and limitations](docs/giveth-settlement-benchmark.md). The benchmark does not establish involvement of the original Giveth recipients or funds.

## Try it without a wallet

Start with the user path you need. No account, faucet, credentials or money is needed.

| I am a… | First action |
|---|---|
| Organizer / sponsor | [Practice workspace](https://roundclose.dolepee.com/workspace/): load or enter a 2–16 recipient roster, select one held award, validate and simulate funding. |
| Recipient | [Inspect round](https://roundclose.dolepee.com/inspect/): open a recorded example, see individual award accounting or enter a compatible public Testnet contract for a fresh read. |
| Reviewer | [Check my role](https://roundclose.dolepee.com/policy/#open-plan): compare an intended policy with a separately obtained observation; in Practice, rehearse matching approval/rejection votes. |

**60-second starting path:** Open Workspace, use the example roster, validate and simulate funding. Pay one clear award; see that the held award is still pending. Cast approvals from two different reviewer slots, then collect the held award. This is an illustrative browser-local simulation, not a transaction or a timed performance benchmark. See the actual completed [3GRY settlement](https://roundclose.dolepee.com/evidence/3gry/) separately.

## Run a three-recipient Testnet round

1. In **Workspace**, enter seven different Testnet accounts for the sponsor, three reviewers and three recipients. Use native test XLM and put the second award on hold. Validate the plan and download the JSON.
2. Open [Run a Testnet round](https://roundclose.dolepee.com/round/), choose a fee payer for each claim, and check the deadlines against the Testnet clock. Agree on the updated policy before funding. Save the round file and keep the contract address separately.
3. Each fee payer checks the address in Varial, requests one estimate, reviews the exact fee and signs. **Send once** is a separate decision. Check the receipt and balance, then share the updated round file with the next person. If a reply is missing, look up the original hash.

The browser workflow covers two approvals, the first and second awards and a conditional sponsor refund. A different vote, an extra claim or a state mismatch stops this sequence. The [organizer checklist](docs/organizer-readiness.md) and [wallet guide](DETAILS.md#three-recipient-wallet-workflow) explain the requirements. Only the canonical round page offers transaction actions. The public address check on the policy page is separate.

The seven 3GRY transactions used a private local interface with user-confirmed Varial actions. Its receipts establish the Testnet settlement. End-to-end settlement through the new public page remains unverified.

## Why use one pool?

| Outcome | Contract behavior after funding |
|---|---|
| Clear award | An eligible claim can be relayed independently of the held award's votes; destination and amount remain fixed. |
| Two matching approvals | The held recipient becomes eligible to receive the fixed amount in a separate claim. |
| Two matching rejections | The disputed amount can be claimed only as precomputed capped proportional bonuses to eligible clear recipients. |
| Timeouts | A separate call after the decision cutoff can refund the unresolved hold; after the claim cutoff a close call refunds the unclaimed committed amount to the fixed sponsor. |

No service is scheduled to call the contract automatically, and people decide disputes. The scope is **one hold in a 2–16-recipient round**, not fundraising, eligibility discovery, KYC, or complete quadratic-funding computation. The [technical guide](DETAILS.md#why-use-one-pool) explains native Stellar Asset Contract settlement, deterministic rounding and exact ledger boundaries.

What differentiates this from ordinary payment batches, claimable balances or milestone escrow is the **fixed post-funding decision branch** and predetermined fallback recipient, not the ability simply to pay clear awards early. The [documented comparison](DETAILS.md#documented-comparator--same-terms-different-controls) includes Stellar Disbursement Platform (which is stronger at bulk onboarding and operations), multisig, claimable balances and Trustless Work. No savings, market adoption or performance advantage is asserted.

## Genuine Testnet proof

| Exhibit | What the retained records support |
|---|---|
| **[3GRY, 28 Dec](https://roundclose.dolepee.com/evidence/3gry/)** | Seven actual receipts; 0.4 clear + 0.3 approved paid, 0.2 unclaimed refunded; final recorded ledger 6,490,884. [Index](evidence/3gry/receipt-index.json) and [policy](evidence/3gry/intended-policy.json). |
| [SBR7Q, 25–26 Dec](https://roundclose.dolepee.com/evidence/) | Seven actual receipts; 0.6 clear + 0.2 approved paid; 0.1 unclaimed refunded; zero remaining. See [receipt details](DETAILS.md#genuine-testnet-proof) and [index](evidence/sbr7q/index.json). |
| [RCUSD, 18 Dec](evidence/rcusd-dec18/README.md) | 15 clear claims before rejection, 12 bonus payments, 50 self-issued test RCUSD exhausted. Original archive reported 38 successful receipts; supplemental check verified 28 of 32 targeted signed envelopes. Separate close proof and current state are not established. [Dated payment-effect readback](evidence/rcusd-dec18/HORIZON-READBACK-20261228.md). |
| [Native XLM timeout, 22 Dec](HISTORY-IMPORT.md#historical-testnet-material) | Recorded clear payout of 0.6 and sponsor refund of 0.3; expired/closed state observed, no held payment. |

The sponsor is the transaction signer on creation and funding in the two seven-receipt approval runs. The recorded post-funding reviewer fee payers signed the later transactions. Recipient wallet control and independent human reviewer participation were not demonstrated. This is not a claim of a signature-free system.

In the **historical SBR7Q** round only, the clear 0.6 payment preceded the second review vote by 731 ledgers (3,655 seconds). This is an observed interval, not a demonstrated time saving against another process.

**Observed fees across all seven transactions:** SBR7Q 0.0656879 test XLM; 3GRY 1.1819836 test XLM (0.0031934 post-funding in each). The larger later deployment fee exceeds the 0.9 test pool in that exhibit. [Full fee breakdown and caveats](DETAILS.md#recorded-network-fees).

## Reproduce without a wallet or funds

Node.js 24 recommended (minimum 22.12.0) and npm. From a fresh checkout:

```sh
git clone https://github.com/dolepee/roundclose.git
cd roundclose
npm ci --ignore-scripts
npm test
npm start
```

Open the printed loopback URL for the local workspace. For the separate static website:

```sh
npm run build:pages
npm run test:pages
```

Check the contract inputs and the separate evidence, practice and ledger-boundary tests from the same source.

```sh
npm run verify:contract-source
node --require ./qa/Loopback-Only.cjs --test qa/observation-cutoff-boundary.test.cjs qa/lane-c-practice-ux.test.cjs evidence/3gry/verify-horizon-observations.test.cjs
```

[Check what the tests establish](DETAILS.md#test-coverage). The static build requires a clean output directory. Local and preview origins allow file review and exercise the offline tests. They cannot use the Testnet wallet controls.

For the dated retained Horizon observations, run `node evidence/3gry/verify-horizon-observations.cjs`. This is an offline check of the selected historical public records, not a fresh provider read. See the [3GRY](evidence/3gry/HORIZON-READBACK-20261228.md) and [RCUSD](evidence/rcusd-dec18/HORIZON-READBACK-20261228.md) companions for scope and limitations.

For the archived SBR7Q proof, run `npm run verify:packet -- --verify path/to/sbr7q-reconciliation.json` on the [downloaded reconciliation JSON](https://roundclose.dolepee.com/reports/sbr7q-reconciliation.json). A separate `npm run verify:sbr7q` requests read-only official provider records and can return UNAVAILABLE. [Offline and fresh-check instructions](DETAILS.md#optional-provider-check).

## Contract and native action code

- [Detailed product and verification guide](DETAILS.md): complete workflows, receipt table, policy checks, manual inspection, proof boundaries and commands.
- [Soroban source](baseline/src/lib.rs) and [contract reproduction](CONTRACT-REPRODUCTION.md): the exact retained deployed WASM passed five native harness tests; freshly rebuilt WASM passes bounded behavior tests but does **not** match deployed bytes.
- [Real grant benchmark](docs/giveth-settlement-benchmark.md) and [organizer readiness](docs/organizer-readiness.md): source-backed use case, suitability boundaries and operational risks.
- [Genuine development history](HISTORY-IMPORT.md): imported and sanitized actual source history; reconstructed commit IDs differ.

## What is not claimed

This is a Testnet product. Practice never writes to the chain. State reports reconcile provider observations and headers but do not prove ledger-entry inclusion. Public role verification is a short-lived key/message check, not a claim of entitlement or independent human control. Testnet reliability, production-grade lifetime maintenance, official USDC settlement, production audit, throughput/cost advantage and adoption are not demonstrated. See [full evidence and product limits](DETAILS.md#what-is-not-claimed).

Solo project, built with AI assistance and separate automated evidence reviews for Stellar Hacks: Full Orbit, 14–29 December 2026. [MIT license](LICENSE).
