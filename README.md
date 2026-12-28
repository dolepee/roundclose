# RoundClose

**Keep grant payouts moving while one award is disputed.** Set the terms for 2–16 recipients, hold one award for review and let everyone else collect independently.

[Open RoundClose](https://roundclose.dolepee.com/) · [Practice with your roster](https://roundclose.dolepee.com/workspace/) · [See the receipts](https://roundclose.dolepee.com/evidence/) · [Read the Soroban contract](baseline/src/lib.rs)

One recipient collected **0.6 test XLM** from a locked **0.9 test XLM** pool **731 ledgers before the second approval**. The held recipient later collected 0.2. Another clear award of 0.1 went unclaimed and returned to the sponsor. The round finished with zero remaining.

## Try it without a wallet

1. **Organizers and sponsors** can enter a roster in the [practice workspace](https://roundclose.dolepee.com/workspace/), pick one award to hold, set a cap and apply changes. Fund the simulated pool. Keep the tab open for the next steps.
2. **Recipients and reviewers** can collect a clear award, cast two matching approvals, collect the held award, advance the practice ledger and close. Start over for a rejection or timeout. Practice never writes to Stellar.
3. **Anyone** can [inspect a round](https://roundclose.dolepee.com/inspect/). Review dated examples offline after page load, open an individual award notice or enter a compatible public Testnet contract address. Choose **Read round state** for a new read. No account or sign-in is required.

[Source and history provenance](HISTORY-IMPORT.md) · [Public workflow](#try-it-without-a-wallet) · [SBR7Q receipts](#genuine-testnet-proof) · [3GRY receipts and role lookup](#follow-the-second-approval-round) · [Local setup](#reproduce-without-a-wallet-or-funds) · [Contract](#contract-and-native-action-code) · [Limits](#what-is-not-claimed)

## Genuine Testnet proof

On 25 December 2026 the [clear payment](https://roundclose.dolepee.com/evidence/#receipt-clear) settled at 18:35:24 UTC in ledger 6,440,013. [Reviewer A](https://roundclose.dolepee.com/evidence/#receipt-reviewer-a) approved at 18:45:49 in ledger 6,440,138. [Reviewer B](https://roundclose.dolepee.com/evidence/#receipt-reviewer-b) approved at 19:36:19 in ledger 6,440,744.

The interval from payment to the second vote was **1h 00m 55s** (3,655 seconds). It describes one recorded payment in this round. It cannot establish how long anyone would have waited under another process.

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

25–26 December 2026, same approved and closed round SBR7Q. Seven actual transactions, one immutable policy: 0.9 test XLM funded, 0.6 paid while the held award was unresolved, two distinct reviewer accounts approved (zero XLM transfer), then the fixed held recipient received 0.2.

Reviewer A relayed both the clear and held claims; neither required a sponsor or recipient signature.

After strict claim cutoff 6448351,

Reviewer A relayed a 0.1 test XLM refund to the fixed sponsor at ledger 6450523 (application order 23; actual fee 0.0007994 test XLM).

The retained public Gateway and Horizon evidence, replayed with the pinned verifier, confirms the recorded post-state at ledger 6450534 is closed, 0.8 paid, 0.1 returned, zero remaining and zero native balance.  The role accounts were operator-controlled, not independent human reviewers.

The Evidence page presents these same seven official Horizon receipt links. The pinned public RPC receipt bytes and index are in evidence/sbr7q.

The local verifier recomputes canonical transaction hashes, signatures, result commitments, native asset transfer events, immutable policy and committed state; the retained four-key state snapshot rechecks the final canonical header, closed state and native balance.

No live network read is claimed by the recorded evidence. No private owner approvals or custody artifacts are included.

![RoundClose recorded Stellar Testnet lifecycle: 0.6 clear paid, 0.2 held paid, 0.1 returned, zero remaining](docs/roundclose-overview.svg)

## Review a three-recipient Testnet plan

On the static site, use [Workspace](https://roundclose.dolepee.com/workspace/) to enter a native test XLM plan. Give the sponsor, three reviewers and three recipients distinct public accounts. Hold recipient 2. Validate the changes and choose **Review this plan** under **Save or reopen a practice plan**. Or [open a saved plan](https://roundclose.dolepee.com/workspace/#round-review). Use a separately saved intended policy to compare terms if you have one.

Choose the fee payer for each of the two planned award transfers. Either the recipient or reviewer A may cover the fee. The recipient address stays fixed. The seven-step review assumes two approvals and a third award still unpaid when the window ends. That recipient can claim through the cutoff. A different sequence or rejection remains valid on its own terms, outside this review. Use the full practice planner or inspect the real contract for other paths.

For a round already underway, expand **Resume from receipts**. Enter the complete Testnet contract address from your records. Choose original successful Stellar RPC getTransaction JSON files in order from creation, or the corresponding receipt set, plus a separately exported state-only report at or after the last receipt. Each result must include the signed envelope, result and transaction metadata. A transaction list, notice or policy comparison cannot substitute for the original records.

The review checks transaction bodies, signatures, amounts, destinations, votes, fees as reported and the state after each step. It matches the final step against your state report. The browser exports a read-only summary with file digests and no transaction envelopes. With matched receipts and state, **Save round statement** creates a printable HTML file with public addresses, amounts and fees. Open it offline. Paste the full transaction hash to locate a recorded action. If the hash is missing, check the original transaction and current contract state before taking any action. Never infer failure or send again from a missing match. Only deliberate clicks on Testnet record links open Horizon. Keep the exact input files privately so someone else can reproduce the result. These records cannot establish ledger inclusion, wallet control or the latest eligibility. The public app does not deploy, fund, sign or send.

## Follow the second approval round

[Open the separate 3GRY record](https://roundclose.dolepee.com/evidence/3gry/) or [read the 7 transaction references](evidence/3gry/receipt-index.json). At ledger 6,490,884, recipients had received 0.7 from a 0.9 test XLM pool. The [closing receipt](https://horizon-testnet.stellar.org/transactions/6bfe6037b9c4a4ddc428d7f5c52983206d6106c5c1bdfd7586924d20d33d9e6f) shows the unclaimed 0.2 returning to sponsor NO2R, leaving zero.

[DJBF received 0.4](https://horizon-testnet.stellar.org/transactions/cfa5b88624a0d94b4f7df90deb96798f5dc860bae0f607b2a8653ae7c1f9b6dd) before either reviewer voted. [Reviewer A](https://horizon-testnet.stellar.org/transactions/715087e2951f34d1de853966412ad5b7ad1963c4cb9d0833d32e3909738b10be) and [Reviewer B](https://horizon-testnet.stellar.org/transactions/b75dcf93009fc21494195ecd9a052bb31ae5dfb6c5a4f8c017d24c12f772b56b) each cast one approval with no transfer. A relayed [the 0.3 payment to EREN](https://horizon-testnet.stellar.org/transactions/9f29979dab13d0b3bfe83dc3b0d431790cbdc13aeaff3497b3530103709a3556). The contract fixed both recipients. The sponsor signed creation and funding only. A paid the network fees for both awards. The operator used a private local interface with Varial. This run establishes no public signing workflow or ownership of the recipient wallets.

### Check your role and reproduce a comparison

1. On the static site, open [Check my role](https://roundclose.dolepee.com/policy/#open-plan), load [the intended policy](evidence/3gry/intended-policy.json), select Recipient 2 and check the role.
2. Choose **Open a state report**, load [the separate state report](evidence/3gry/after-close.json), check the contract address, and select **Compare policy to selected observation**. The report attributes 0.3 test XLM to EREN.
3. Save **Download comparison packet JSON** as `comparison.json` in the repository root. With the pinned dependencies installed, run this from that directory.

```sh
node app/round-file-check.cjs CCU5KVLESVRV3Y3MPA3POOA4SCIGWMEJHXBZVLLGADHU7PJXUUEL3GRY evidence/3gry/intended-policy.json evidence/3gry/after-close.json comparison.json
```

The verifier must return `comparisonReproduced` as true at ledger 6,490,884. It recomputes the file from the separately selected policy and report. Never extract the source report from the comparison you are trying to check. A consistent file cannot authenticate a payer or prove ledger inclusion. Use the separate original transaction links to check the actual transfers. The stored version 1 report has a fixed Gateway label. This round used Stellar Testnet RPC and Horizon.

## Why use one pool?

A small grant committee can coordinate separate escrows for early payments, or reproduce this policy across several systems. RoundClose puts the rules in one Soroban contract. The sponsor funds it once via the native XLM Stellar Asset Contract (SAC). The policy fixes the recipients, amounts, cap, three reviewer accounts, disputed award, rejection allocations and deadlines. It needs no bridge, custom token, external oracle, trusted relay service or custodial backend.

The sponsor cannot change destinations or release amounts after funding. Clear claims are independent of the vote. Two of three designated reviewer accounts must agree. Approval enables a separate claim to the held recipient. Rejection enables only the precomputed bonus claims to eligible clear recipients. The contract splits the held amount in proportion to their original awards, applying the cap and distributing the leftover stroops by largest remainder. Original row order breaks ties.

Stellar ledger sequence determines the deadlines. Votes are allowed through the decision cutoff and claims through the claim cutoff. On a funded, open round anyone able to submit a valid fee-paying transaction can relay eligible claims to the fixed recipients or call the following functions when permitted.

- **After the decision cutoff**, `expire_dispute` requires a pending decision. It returns the held amount to the predetermined sponsor. Clear claims remain open through the claim cutoff.
- **After the claim cutoff**, `close` returns the committed pool minus payments and prior refunds to the fixed sponsor. It also closes a still-pending dispute. Extra deposits are excluded.

A person or service must submit each call. Nothing runs automatically at a deadline. People decide disputes. This workflow does not assess reviewer fairness or token issuer risk.

## Who controls the held award?

Independent payments can release clear awards early. RoundClose also fixes **who gets the disputed share under each outcome** at funding. Reviewers vote to approve or reject. Any fee-paying caller can claim an eligible amount for its fixed recipient. The sponsor cannot edit recipients, amounts or release rules. Each pool supports 2–16 recipients and one hold.

### HISTORICAL TESTNET · Native XLM approval

[Seven SBR7Q receipts](evidence/sbr7q/index.json) show 0.9 test XLM funded. Of 0.7 eligible, **0.6 was paid before either vote**. Two operator-controlled reviewer accounts approved. Reviewer A relayed both claims and close. The held recipient received 0.2. The sponsor recovered the unclaimed 0.1. Total paid was 0.8, with zero remaining.

The clear payment preceded the votes by 10m 25s and 1h 00m 55s (731 ledgers to quorum). These intervals describe one run.

The five transactions after funding required **zero sponsor or recipient contract approval signatures**. Reviewers still signed and paid fees. Network fees totaled **656,879 stroops (0.0656879 XLM)** across all seven transactions including deployment and funding. The five later transactions accounted for **31,934 stroops (0.0031934 XLM)** of that total. Both figures exclude original WASM upload and role provisioning.

### LOCAL MODEL · Same roster and claims

Keep the [SBR7Q policy](evidence/sbr7q/deploy.json), 1 XLM per-recipient cap and 0.9 pool. Recipient 1 collects 0.6 and any bonus. Recipient 2 collects only on approval. Recipient 3’s 0.1 and any bonus stay unclaimed. Two matching votes out of three decide through ledger 6,444,031. Claims run through 6,448,351. A caller can expire an unresolved hold after the first cutoff and close after the second.

| Outcome | Where the held 0.2 goes | Paid (XLM) | Sponsor return (XLM) |
| --- | --- | ---: | ---: |
| Approve | Recipient 2 claims 0.2 | 0.8 | 0.1 |
| Reject | Recipient 1 claims 0.1714286. Recipient 3 leaves 0.0285714 unclaimed | 0.7714286 | 0.1285714 |
| Timeout | Sponsor receives 0.2 on expiry plus 0.1 at close | 0.6 | 0.3 |

Each row reconciles to 0.9. Rejection uses clear-award weights of 6 to 1 and rounds by largest remainder. Both bonuses fit below the cap. Only approval occurred on SBR7Q. The [timeout observation](evidence/timeout-operator-state-observation.json) covers another round.

### DOCUMENTED COMPARATOR · Same terms, different controls

For the same 0.2 hold, can the sponsor fix both bonus amounts and the refund rules before voting?

| Approach | What already works | What needs coordination |
| --- | --- | --- |
| [Independent payments](https://stellar.org/solutions/payroll-and-disbursements) or [multisig and preauthorized transactions](https://developers.stellar.org/docs/learn/fundamentals/transactions/signatures-multisig) | Pay 0.6 immediately. The sender or signing group ordinarily retains discretion over the rest. | Pre-signed alternatives can constrain branches. Preauthorization binds a specific transaction hash. Organizers still need to coordinate mutually exclusive payouts, exact destinations, deadlines and refunds. |
| [Stellar claimable balances](https://developers.stellar.org/docs/build/guides/transactions/claimable-balances) | Lock fixed amounts with time and Boolean predicates. Claims require claimant authorization. | Time predicates use seconds. Exact ledger cutoffs, reviewer decisions and capped split payments need separate coordination. |
| [Trustless Work multi-release](https://docs.trustlesswork.com/trustless-work/introduction/technology-overview/escrow-types) | Independent milestones isolate a hold. A release signer and dispute resolver have distinct roles. | A custom workflow could match the policy. Specify release authority, rejection allocations and timeout refunds. |

[Gitcoin GR15](https://gov.gitcoin.co/t/proposal-ratify-the-results-of-grants-round-15-and-formally-request-the-community-multisig-holders-to-payout-matching-allocations/11593) describes individual payments pending checks. Its [ratification discussion](https://gov.gitcoin.co/t/proposal-remove-ratification-requirement-for-gitcoin-grants-round-results/19068) addresses delays. RoundClose fixes the reallocation rule at funding, including where excess goes when a cap binds. Related workflows include [Trustless Work V2 Testnet](https://www.trustlesswork.com/escrow-times/news-v2-testnet) and [Boundless grants](https://boundless.userjot.com/updates/p/grants-on-boundless). Documentation alone establishes no buyer demand, cost or speed advantage. No competitor fees, latency or throughput were measured.

### HISTORICAL TESTNET · Separate RCUSD rejection

The [18 December archive](evidence/rcusd-dec18/README.md) covers self-issued test RCUSD, separate from native XLM and USDC. Fifteen clear payments totaling 48.58531 preceded two reject votes. Twelve fixed bonus credits added 1.41469 for **50 paid, zero refunded and zero committed remainder**. One recipient reached the 5 RCUSD cap with 4.98793 plus 0.01207. The other eleven credits shared 1.40262. Three already capped received zero bonus. The disputed recipient received zero.

The archive reported 38 successful receipts. A supplemental check matched 28 of 32 targeted signed envelopes. Four were unavailable. The [public projection](evidence/rcusd-dec18/proof.json) supports allocation checks, with no separate close proof or current-state verification.

Recheck offline with `node --test qa/matched-settlement.test.cjs`.

## Contract and native action code

The original Rust contract and native harness are in `baseline/`. The SHA256 of `baseline/src/lib.rs` exactly matches the in-window [18 December source commit](https://github.com/dolepee/roundclose/commit/abb0f5488747f52646f6af54350799b599ad575a). Soroban SDK 25.1.0 and the source/dependency locks are pinned.

The exact retained Testnet WASM (SHA256 `23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2`) passed all five unchanged native Soroban tests in an isolated local ledger. The two separate fresh locked Rust builds (1.96.0 and 1.96.1) also passed five tests each; four pure Rust math tests passed. But the fresh WASM hashes **do not match** the recorded deployed code. A bounded exact-compiler path-remapped retry matched the byte count but not the hash or function/code/data bytes; no further rebuild was attempted. The reason is not established; the tested behavior does not prove general equivalence. [Exact reproduction details and commands](CONTRACT-REPRODUCTION.md).

## Check a settlement

### Read recorded or current state

The inspector opens with SBR7Q at ledger **6,450,534** on 26 December 2026 at **09:12:10 UTC**. Archived Gateway state and its matching Horizon header establish the recorded observation. The separate branded-site read at ledger **6,451,531**, 26 December 2026 at **10:35:15 UTC**, is also historical.

Choose **Approval** or **Timeout** to select the corresponding address and open its dated recipient accounting without a provider request. The recorded reports are available for download. These examples cannot be saved to the local register as current observations. A different address clears the example.

Only **Read round state** requests a new state observation. It uses the selected contract, requires matching Gateway accounting and Horizon ledger header, and displays the result separately. A stale, unavailable or inconsistent response leaves no current result. Matching historical evidence stays accessible. A different contract never inherits SBR7Q’s amounts.

The inspector provides per-recipient state-only reconciliation for any compatible native-XLM RoundClose contract. It shows the observed paid bits, branch-specific entitlement, sponsor refund attribution, remaining and amounts eligible under the observed policy; the report includes the exact ledger/header and an integrity digest.

Download JSON/CSV or explicitly save up to eight public round snapshots in browser-local storage. Saved snapshots are historical, not current. No automatic refresh, signing, wallet data or receipt provenance is claimed. The default local interface displays the recipient board; the public browser provides exports/register.

A second actual native timeout round (`CBDZTTTNPIRMOZMV3SQ4YTCXMCPVC5QKBPMUYIM4LTQL3VAMBVCPITOT`) was read once at ledger 6458528, reporting Expired/closed, 0.6 paid, 0.3 returned, zero remaining, and derived refund attribution of 0.2 held plus 0.1 unclaimed clear.

Its [recorded state observation](evidence/timeout-operator-state-observation.json) is historical, distinct from the original four receipt exhibit. The retained public-state fixture has no new transaction envelope; it permits offline replay of the exact policy, state and header.

### Follow one recipient

Open [recipient award notices](https://roundclose.dolepee.com/award/) for nine exact historical shareable notices at three retained native observations. Each identifies only the fixed recipient, conditional branch entitlement, paid/eligible/refund attribution at the stated ledger, and receipt links only where independently replayable.

For example, [recipient 3 before close](https://roundclose.dolepee.com/award/CC7HYETPFLOEH7ARD46Q2CVXA6YLFHSXM4UHED53ISKCAVFBV6QSBR7Q/6440875/3/) had 0.1 test XLM observed eligible; the [later recorded close](https://roundclose.dolepee.com/award/CC7HYETPFLOEH7ARD46Q2CVXA6YLFHSXM4UHED53ISKCAVFBV6QSBR7Q/6450534/3/) shows zero eligible and 0.1 attributed to the sponsor refund, not recipient payment. These fixed historical notices need no JavaScript or provider access.

On any compatible manually observed native round, select a recipient in the state board and download an individual state-only JSON notice without other recipient addresses. This export cannot assert individual receipt proof, current eligibility or payment authority, and has no persistent public URL unless it is a pinned historical example. Public Testnet addresses are not private identities.

Verify a pinned notice offline with `node app/recipient-award-build.cjs --verify notice.json`; a generic notice only checks consistency against its source report using `node app/recipient-award-build.cjs --verify-state notice.json state.json`.

### Reconcile the recorded settlement

On Evidence, choose **See payments and award notices**. The closed round shows each recipient’s payment or unclaimed amount, the matching notice and the relevant transaction. Recipient 3 received zero. The close receipt records the sponsor’s pool refund. The final state explains which award remained unclaimed.

**Portable settlement report:** from Evidence, download the [JSON](https://roundclose.dolepee.com/reports/sbr7q-reconciliation.json) or [CSV](https://roundclose.dolepee.com/reports/sbr7q-reconciliation.csv) for all three SBR7Q recipients. The report separates entitlement, paid, held eligibility, rejection bonus (zero in this approved round), unclaimed attribution to the sponsor refund, and remaining; each row links to the exact receipt where applicable. The JSON digest identifies the packet but is not a signature. Verify it by re-deriving the packet from the pinned evidence:

    npm run verify:packet -- --verify path/to/sbr7q-reconciliation.json

### Check the intended policy

In the static build, choose **Check my role** on the home page. Open a shared policy or recorded example, then paste a public Stellar address or choose one listed in the policy. The lookup runs in your browser and proves no account ownership. Keep private keys out of this page.

**Optional address check.** On the [policy page](https://roundclose.dolepee.com/policy/), load a native Testnet practice policy with three recipients and the second award held. Check a listed address, then open **Check this address with Varial**. Lookup and comparison also work without a wallet.

1. Select that Testnet account in Varial. **Check Varial access** checks existing access without requesting permission.
2. If access is missing, **Connect Varial** lets you choose whether to share the selected public address. Verify the site and account in Varial. [Varial can remember the grant](https://github.com/stellar/freighter-developer-docs/blob/main/extension/connecting.md) after **Clear check**. Manage that permission in the extension.
3. Only **Verify one message** requests a signature. Compare the origin, address, role, policy digest, random challenge and times on both screens. Decline any further permission request, different message or transaction.

The browser verifies the message locally with Stellar's SDK. The result is limited to that key and message at the displayed time. It expires within two minutes and never enters a report or a stored session. No ledger query checks the signer’s account weight, current account control, eligibility or balance. The check grants no authority and cannot deploy, fund, claim, vote or send. The extension handles its own permission prompts. A signed message can be visible to the extension. No public wallet interoperability is claimed from offline tests.

To check a report on another device, select **Download state-only JSON** in Inspect. Open the intended policy in **Check my role**, find your address, then choose **Open a state report**. Check the full round address against your own records before comparing. A file stays in that tab. The comparison labels it as user supplied and never attaches an archived receipt to it.

For a historical result, choose an observation and compare explicitly. A sponsor sees the pool totals, a reviewer sees their recorded vote and a recipient sees their award at that ledger. Any refund shown on a recipient row went to the sponsor. Only the exact retained observations can link to archived award notices. A saved observation stays separate from the receipt archive. Changing the address clears the personal result. The downloads omit the lookup and still include the policy roster.

Use the [organizer policy handoff](https://roundclose.dolepee.com/policy/) to convert a validated Practice manifest into an unsigned, uncommitted intended-policy JSON artifact, then independently choose a retained native-XLM or saved public observation. The comparison checks the exact ordered policy fields and recipient amounts, identifies differences, and withholds linked recipient accounting if mismatched.

A matching artifact does not prove advance agreement, who created it, unique contract identity, receipt provenance, inclusion or current state. Recorded reconstructions are retrospective examples, not proof of an advance commitment.

The downloaded comparison packet can be independently rederived against the separately obtained compatible observation using the source verifier; the digest alone authenticates neither document.

A capable locked spreadsheet and independently checked contract policy can calculate the same outcomes; this feature provides portable exact intent and repeatable mismatch explanation, without a measured timing or cost advantage. The policy workspace runs in the static browser build, not the default local HTTP route.

## Reproduce without a wallet or funds

Use Node.js 24 (minimum 22.12.0) and npm. No environment file, API key, wallet, faucet or account is needed for the default product.

    git clone https://github.com/dolepee/roundclose.git
    cd roundclose
    node -e "const [a,b]=process.versions.node.split('.').map(Number); if(a<22||(a===22&&b<12)) { console.error('Node >=22.12.0 required'); process.exit(1) }" && npm ci --ignore-scripts
    npm test
    npm start

Open the printed loopback URL. The local practice form's funding button locks the last validated plan and ignores unsaved edits. Validate first. The public browser-local workspace prevents funding unvalidated changes. Both are simulations.

### Compare two settlement reports offline

From a fresh source directory with dependencies installed, run the static build once.

```sh
npm run build:pages
```

Open `cloudflare-dist/compare/index.html` directly in your browser. Keep the rest of `cloudflare-dist` alongside it. The recorded example opens without a server. Choose **Compare my two reports** to load two state-only JSON exports, earlier ledger first. The files stay in your tab.

If the static build already exists, open the file above. The build refuses to overwrite it. `npm start` runs a separate app that does not serve `/compare/`.

## Verification details and historical checks

### Test coverage

Tests cover receipt and canonical state replay, deterministic allocation, malformed inputs, immutable policies, approval/rejection/timeout and close, boundary controls and the browser bundle. The earlier release recorded **90 Node tests, 15 static/browser checks and 19 HTTP walkthrough checks**. The standard test suite now includes the settlement comparison and the matched payout examples.

For a fresh static build, run `npm run build:pages` once. Run `npm run test:pages` against that build. See [release verification and alternate runtimes](HISTORY-IMPORT.md#product-qualification-and-alternate-runtimes).

### Recorded closed-round refusal

The recorded closed-round guard observation at ledger 6456389 (26 December 2026, 17:20 UTC) is separate from the seven receipts: one actual, unsigned duplicate-claim simulation returned `Denied::State` (code 3), with observed entries unchanged and no signature, submission or fee. This is not a current live check or a live rejected-vote proof.

A separate actual isolated Chrome browser qualified the same one-shot unsigned check with normal cross-origin access at ledger 6458171 (19:48 UTC), no wallet, fee or submission.

On the public inspector, **Run live unsigned guard check** is a fixed SBR7Q-only manual check, one attempt per page visit, no auto retry or transaction export. If the provider refuses access or public entries do not reconcile, use recorded evidence.

The isolated browser used a real loopback origin; the production origin has not yet been simulated.

### Optional provider check

**One-command optional fresh check** (requires official provider access):

    npm run verify:sbr7q

It replays the pinned recorded receipts and compares seven exact Horizon transaction records (hash, success, ledger, fee, timestamp, source, operation count, envelope and result XDR text digests), then compares a fresh Gateway state whose header is cross-checked with Horizon. Returns MATCH, MISMATCH or UNAVAILABLE; non-MATCH exits nonzero. No retry, signing, wallet or chain write. Historical event/native transfer verification comes from the pinned XDR replay, not from fresh Horizon metadata. The state read is not a cryptographic ledger-entry inclusion proof. Testnet history and provider availability may change; the offline packet remains distinct.

A single independent bounded live run on 26 December 2026, 13:58:58–13:59:00 UTC returned seven of seven Horizon receipt matches and state MATCH at ledger 6453975, header `bfe137e4983d693fe221f7002caf8e65bd1d8315a65f3562674783779fc3ffa0`, zero native balance and zero surplus.

It used SDK 17.5.0 and native fetch with an existing historical dependency installation (Axios 1.20.0, not the active lockfile's 1.22.0). The exact current lockfile-version installation was separately used for offline tests (SDK 17.5.0, Axios 1.22.0, semver 7.8.6). The live observation is not a promise of future results or a clean-lock live replay.

## What is not claimed

- **Live product boundary:** the public app exposes recorded receipts, practice, a manual native-XLM state inspector and fixed closed-round unsigned refusal check, not generic live wallet signing, funding or dispatch. Anyone can practice and inspect a round without creating a live one. The historical runner is not a supported public wallet route.
- **State boundary:** the inspector reconciles Gateway-reported accounting and cross-checks a canonical Horizon/RPC header; it does not cryptographically prove ledger-entry inclusion. Uncommitted native surplus is displayed separately, never paid/refunded by the round; no rescue function exists. Provider outages or mismatches withhold the result.
- **Production limits:** the preserved Soroban source emits no dedicated round events (native token transfer events remain available); its coarse Denied errors and constructor-only TTL extension need richer monitoring and lifetime maintenance for production. It is not a production audit or stablecoin/bridge product.
- **People and market:** no reviewer-fairness result, real-world adoption or measured throughput/cost advantage is claimed. The native-XLM rejection path is verified in offline harness and practice, not in the completed SBR7Q chain run. The separate Dec18 issued-test RCUSD historical companion records rejection and capped redistribution, with explicitly scoped archive and supplemental receipt verification.
- **Build identity:** fresh Rust builds did not reproduce deployed byte identity; the exact retained deployed WASM was tested directly. See the reproduction report above.

Historical timeout and ordinary funding evidence remain linked from [Evidence](https://roundclose.dolepee.com/evidence/) and [source history](HISTORY-IMPORT.md#historical-testnet-material). Testnet history can expire or reset; never use fixture addresses with real funds.

## Genuine source history and release provenance

Full Orbit judging period: 14–29 December 2026. Original source commit: 18 December; imported genuine development lineage: 18–21 December; reviewed public releases: 24 and 26 December; completed SBR7Q lifecycle: 25–26 December. The reviewed import preserves actual source history with privacy redactions, so reconstructed commit IDs differ. [History details, older receipts and release verification](HISTORY-IMPORT.md).

The solo project used AI-assisted development and separate automated evidence reviews. Only work from the 14–29 December 2026 Full Orbit window is intended for judging.
