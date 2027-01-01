# RoundClose: detailed product and verification guide

[Back to the concise product overview](README.md) · [Real settlement benchmark](docs/giveth-settlement-benchmark.md) · [Operating checklist](docs/organizer-readiness.md)

**Keep grant payouts moving while one award is disputed.** Set the terms for 2–16 recipients, hold one award for review and let everyone else collect independently.

[Open RoundClose](https://roundclose.dolepee.com/) · [Practice with your roster](https://roundclose.dolepee.com/workspace/) · [See the receipts](https://roundclose.dolepee.com/evidence/) · [Read the Soroban contract](baseline/src/lib.rs)

In the historical SBR7Q round, one recipient collected **0.6 test XLM** from a locked **0.9 test XLM** pool **731 ledgers before the second approval**. The held recipient later collected 0.2. Another clear award of 0.1 went unclaimed and returned to the sponsor. The round finished with zero remaining.

## Try it without a wallet

1. **Organizers and sponsors** can enter a roster in the [practice workspace](https://roundclose.dolepee.com/workspace/), pick one award to hold, set a cap and apply changes. Fund the simulated pool. Keep the tab open for the next steps.
2. **Recipients and reviewers** can collect a clear award, cast two matching approvals, collect the held award, advance the practice ledger and close. Start over for a rejection or timeout. Practice never writes to Stellar.
3. **Anyone** can [inspect a round](https://roundclose.dolepee.com/inspect/). Review dated examples offline after page load, open an individual award notice or enter a compatible public Testnet contract address. Choose **Read round state** for a new read. No account or sign-in is required.

[Source and history provenance](HISTORY-IMPORT.md) · [Public workflow](#try-it-without-a-wallet) · [SBR7Q receipts](#genuine-testnet-proof) · [SBWD public record](#check-the-public-round) · [3GRY receipts and role lookup](#follow-the-second-approval-round) · [Local setup](#reproduce-without-a-wallet-or-funds) · [Contract](#contract-and-native-action-code) · [Limits](#what-is-not-claimed)

## Compare caps before funding

Open the [hosted browser practice Workspace](https://roundclose.dolepee.com/workspace/) to enter or reopen a valid plan. The cap comparison is part of the static browser build, not the default local interface started by `npm start`. In **Compare caps before funding**, enter an **Alternative maximum award** and choose **Compare caps**. To try the public-data example, expand **Try a published-round illustration**, select **Load 2025 Giveth illustration** to deliberately load the practice roster, and then choose **Compare caps**. Compare the current cap with one proposed cap on the same roster. This comparison keeps the original amounts, recipient and reviewer addresses, hold, asset, deadlines and row order fixed. It does not deploy, fund, vote, sign, or amend a round. A proposed cap is not an agreement. To adopt it deliberately, use the existing validation and plan-save flow, then share the selected policy separately for review.

- **Pending:** clear base awards remain eligible for separate claims after actual funding. The held award is not yet eligible.
- **Approval:** two matching approvals make the held recipient eligible for their fixed award; a vote itself moves no pool funds (a real transaction can incur a network fee). A separate eligible claim pays the recipient.
- **Rejection:** two matching rejections make the deterministic capped bonuses available to the clear recipients. Compare each row's original award, bonus, total eligible amount and change between caps. The held recipient receives zero. No clear recipient forfeits their original base because of a lower bonus. These are eligible amounts, not payments already made.
- **Timeout:** if no two reviewers have agreed and the decision is still pending after the decision cutoff, a caller can return that hold to the fixed sponsor. Clear awards remain claimable through the claim cutoff. After the claim cutoff, close returns the committed balance not already paid or refunded; no automatic transfer is scheduled.

A valid policy must be able to distribute the whole disputed award in the rejection branch within the caps. A cap making that branch infeasible is not a smaller valid payout plan. Unclaimed awards are a separate matter.

The historical Giveth source inspires a 16-award practice round with 50 units, a 1.41469-unit hold and caps of 5 (10%) and 5.5 (11%). The hypothetical higher cap moves **0.5699314 practice units**, or **40.29% of the held amount**, from the smaller eleven clear awards to the four largest. All 15 clear awards have different bonuses; 4 gain bonus and 11 receive less. The clear base awards are unchanged and both eligible rejection totals are 50. This is a policy distribution tradeoff, not a savings, fairness or adoption claim. [Exact example and full figures](docs/giveth-settlement-benchmark.md#counterfactual-cap-comparison-before-funding).

The practice example uses fictional identities and exact integer arithmetic with 10,000,000 internal units per practice unit. Those units are chosen for this example, not independently verified on-chain token precision. For an actual verified native XLM amount, one XLM is 10,000,000 stroops. For unverified assets, the comparison shows practice units alongside raw integer base amounts, not verified token amounts; do not label the fictional asset as XLM, RCUSD, USDGLO or official USDC.

This pre-funding comparison is distinct from [Compare settlement reports](https://roundclose.dolepee.com/compare/), which compares observed accounting for the same round, and the [intended policy check](#check-the-intended-policy), which compares a selected policy to an observation. The public three-recipient workflow has three recorded Testnet examples. [O3E3](#check-a-split-vote) shows a 1–1 tie with two clear claims before the deciding vote. [SBWD](#check-the-public-round) shows approval. [JDBS](#check-the-rejection-and-bonus) shows rejection, one bonus claimed and the unclaimed bonus returned to the sponsor. The separate nine-step preset for matching rejections with both bonuses claimed has offline coverage only. The browser Workspace comparison does not create a separate export; existing plan JSON continues to represent the selected, validated terms. The default local HTTP route does not offer this static-site feature. The historical RCUSD rejection record is not a live result from this practice comparison.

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

Reviewer A relayed both the clear and held claims, signed the transactions and paid their fees. No additional sponsor or recipient signature was required by those contract calls.

After strict claim cutoff 6448351,

Reviewer A relayed a 0.1 test XLM refund to the fixed sponsor at ledger 6450523 (application order 23; actual fee 0.0007994 test XLM).

The retained public Gateway and Horizon evidence, replayed with the pinned verifier, confirms the recorded post-state at ledger 6450534 is closed, 0.8 paid, 0.1 returned, zero remaining and zero native balance.  The role accounts were operator-controlled, not independent human reviewers.

The Evidence page presents these same seven official Horizon receipt links. The pinned public RPC receipt bytes and index are in evidence/sbr7q.

The local verifier recomputes canonical transaction hashes, signatures, result commitments, native asset transfer events, immutable policy and committed state; the retained four-key state snapshot rechecks the final canonical header, closed state and native balance.

No live network read is claimed by the recorded evidence. No private owner approvals or custody artifacts are included.

![RoundClose recorded Stellar Testnet lifecycle: 0.6 clear paid, 0.2 held paid, 0.1 returned, zero remaining](docs/roundclose-overview.svg)

## Three-recipient wallet workflow

Use the [canonical round page](https://roundclose.dolepee.com/round/) with a Testnet account in Varial. Open that exact HTTPS route as a visible top-level tab, with no added query parameters or URL fragments. A browser needs secure storage, Web Locks, secure randomness and support for detecting a user gesture. Each person can review the same public file on a different device. A browser that supports the Varial extension is required to sign. Practice, the policy page and receipt inspection remain separate.

For new participants, follow [Stellar's official Varial Testnet setup guide](https://developers.stellar.org/docs/build/guides/freighter/connect-testnet). The guide links the extension and describes switching networks and obtaining free test XLM. All seven role accounts must already exist on Testnet; actual fee payers need sufficient available test XLM, and the sponsor needs the full pool plus fees. Use dedicated test accounts; do not import mainnet funds or share recovery phrases. RoundClose does not provision accounts, custody keys or fund wallets.

**If a tie is possible**, start a new plan in [Independent review](docs/independent-review.md). A and B each choose a vote. If they split, A can relay the two clear awards and C can break the tie. Existing fixed sequences keep their original order. Files cannot switch between modes.

### Prepare the plan

The sponsor enters three distinct reviewers and three recipients in [Workspace](https://roundclose.dolepee.com/workspace/). Expand **Role addresses, asset and ledger cutoffs**, select **Use native test XLM** and hold the second award. Use a different existing Testnet account for each of the seven roles. Select **Validate and update draft**, then expand **Save or reopen a practice plan** and choose **Download plan JSON**. Keep it private if it includes personal names.

On the round page, open the validated plan. Choose a review method. Only the approval and rejection presets ask you to select two claim fee payers. Select **Review plan**, then **Check Testnet deadlines**. Choose **Apply new dates** only if the deadlines suit your plan. The decision and claim windows begin at the same observed ledger and extend 2,400 and 3,600 ledgers. Five seconds per ledger gives about 3 hours 20 minutes and 5 hours respectively. Exact ledger numbers govern the contract.

Applying new dates changes the policy digest. Share the revised policy before continuing. A planned contract address proves neither deployment nor the terms.

**Approval or rejection preset.** The recipient can submit their own claim or reviewer A can relay it. The destination and amount stay fixed. Select **Make a round file** once, **Save in this browser**, and **Download round file** before taking a wallet action. Compare the full address separately and, before creation, the policy digest as well. For rejection also compare the sequence code.

**Independent review.** Confirm A will be available for every claim and close. A votes before B. Leaving without voting never passes a turn to someone else. C votes only on a tie. Save the plan and policy, select **Assign a contract address** and **Save in this browser**. Select **Check Testnet state**, then choose the action. The first round file requires a creation receipt and matching state. At each handoff send one confirmed file and share the **full contract address**, **policy digest** and **round identity** separately. Follow the [independent handoff guide](docs/independent-review.md).

### Committee review

Choose **Committee review** at setup if any two of the three reviewers may need to decide without the third. The guide checks the same funded roster and immutable cap. Existing presets and ordered Independent review files keep their original rules. In a private Stellar Testnet preview, B and C rejected the held award without A. C relayed both clear payments and the only bonus. One operator controlled the reviewer accounts. Recipients did not sign.

1. Keep the plan and policy. Choose **Assign a contract address**, **Save in this browser** and **Check Testnet state**. The sponsor creates and then funds in separate transactions. Share the first confirmed file only after verifying the creation receipt and matching state.
2. At every handoff, compare the full contract address, policy digest and round identity received separately. Save in the receiving browser and check the latest Testnet state. Pass a single confirmed file forward. If a transaction remains pending, check its original hash in the browser that sent it.
3. Open the reviewer account that will pay the fee. Each reviewer can vote once. Leaving without voting leaves the ballot available until the voting deadline. Two matching votes settle the decision. During a split, the remaining voter can decide and the clear awards stay available.
4. Each eligible payment needs a separate claim. A, B or C can relay it. For awards of 0.5, 0.1 held and 0.2 test XLM with a 0.5 cap, rejection gives the third recipient the full 0.1 bonus. The first recipient already has the maximum award and has no bonus to claim.
5. After the claim cutoff, any reviewer can review the balance and call close. The fixed sponsor receives the remaining balance. An empty close moves no money.

### Approval sequence

| Step | Who submits | Result to check |
|---|---|---|
| Create | Sponsor | One new contract, no funding. The network charges a creation fee. |
| Fund | Sponsor | The exact pool moves to the approved contract. |
| Pay the clear award | Recipient 1 or reviewer A | The contract pays recipient 1. |
| Approve the hold | Reviewer A | The award remains pending. No payment. |
| Approve the hold | Reviewer B | The award becomes claimable. No payment. |
| Pay the approved award | Recipient 2 or reviewer A | The contract pays recipient 2. |
| Close | Reviewer A | After the cutoff, the remaining committed balance goes to the original sponsor. |

The contract lets other eligible callers relay fixed payments. This guided path covers the listed sequence. The third clear award remains claimable through the claim cutoff. If it is paid, if reviewers disagree, or if another action changes the state, stop and use [Inspect](https://roundclose.dolepee.com/inspect/). A refund requires an external caller and only returns the unclaimed balance.

### Rejection sequences

Both fixed rejection sequences use the same contract as approval. The planned order coordinates teammates. It cannot require a rejection, prevent a claim or change a beneficiary. Reviewers who disagree in either fixed sequence should stop. For a new round with open voting, choose [Independent review](docs/independent-review.md) at setup. If a valid action outside the planned order occurs, use [Inspect](https://roundclose.dolepee.com/inspect/) to check the current state.

**Worked example.** A sponsor funds 0.9 test XLM. The awards are 0.4, 0.3 held and 0.2. The per-recipient cap is 0.5. Recipients 1 and 3 collect their clear amounts, in that order. Reviewer A and then B reject the hold. Neither vote moves funds. Recipient 2 receives zero. Recipient 1 has only 0.1 of cap room, so 0.2 of the held amount goes to recipient 3 as a bonus. The guide requires two positive bonuses. The recipient or reviewer A can pay each claim fee. Each recipient’s chosen fee payer also handles that recipient’s bonus.

| Planned sequence | After vote B | Paid to recipients 1 / 2 / 3 | Sponsor at close | Pool after close |
|---|---|---|---|---|
| Both bonuses claimed · 9 actions, offline only | Claim 1’s bonus, then 3’s | 0.5 / 0 / 0.4 | No transfer | 0 |
| First bonus unclaimed · 8 actions, [JDBS](#check-the-rejection-and-bonus) | Claim 3’s bonus only | 0.4 / 0 / 0.4 | 0.1 if still unclaimed | 0 |

Recipient 1 can claim through the cutoff. Only a later close can return the unclaimed bonus. Even an empty pool needs a caller to close. The on-chain policy digest is identical across sequences with the same terms. On a rejection handoff, confirm the **sequence code** separately with your teammate. It covers the round, claim order, planned votes and fee payers. A matching code alone cannot identify the sender or establish agreement. Keep the original round file if anything differs.

### Take one action

1. Continue the saved setup or open the latest confirmed round file. Independently check the identifiers for your mode. Save locally. In Independent review, check Testnet state and select one action. Use the named fee payer in Varial on Testnet. **Check Varial access** reads the selected public address. Connect only if you agree to share that address. Sharing an address does not prove ownership.
2. Request an unsigned estimate for one step. The default limit is 0.1 test XLM. Creation alone exceeded that limit in [SBWD, JDBS and O3E3](#recorded-network-fees). Only creation lets you set a higher review limit, up to 1.5 test XLM. Creation may cost more than the pool and cannot guarantee subsequent funding. Never reuse a past fee approval.
3. Compare source, beneficiary, amount, maximum debit, hash and deadline. Check the prompt personally. Signing and **Send once** are separate choices. A signed transaction is held in memory while the review remains valid. A page change can end the review. There is no automated retry.
4. Check the original receipt and resulting state. Download the new round file for the next payer. To recover a missing response, reopen the original saved round in the same browser. Check the displayed hash before taking another action. A dispatched record stays locked to that original hash. If the browser never dispatched it, recovery requires expiry, an unchanged payer sequence and the expected round state.
5. After settlement in a preset, download the receipt set, statement and state report. In Independent review, download the confirmed round file with its receipts and the separate dated state report. The preset statement and receipt-set exports are unavailable in this mode. Both guides omit original roster labels, wallet permissions and unused signatures. There is no shared server journal. Avoid competing browser sessions and stale files.

### Missed preset steps

If a funded preset stops because a vote or claim was missed, continue from the latest saved round. Resolve a pending hash in the original browser first. A missing response or failed call after dispatch stays locked. Do not send the action again.

1. Choose **Check Testnet state**. A missed vote ends that voting sequence. Recipients can still claim eligible amounts through the last claim ledger.
2. Once a ledger strictly after the claim cutoff has closed, check the state again. The guide compares the original policy, successful receipts and contract balance. An extra vote, unexpected payment or conflicting record stops the review.
3. Choose **Review closing this round** and check the amount and original sponsor address. The refund covers the actual unpaid balance. A single vote leaves the held award undecided until close. If 0.4 of a 0.9 test XLM pool was paid, the return is 0.5.
4. Reviewer A checks the fee, signs and submits the close as a separate action. Verify the original receipt and resulting state, then download the updated round, receipts and statement. The shorter history contains only completed steps. Reopen it with a version that supports closing after missed steps.

This route applies to the fixed approval and rejection presets. Independent review uses its own action selection. A saved report cannot authorize a transaction.

### Evidence and availability

The round page uses Stellar Testnet RPC and a Horizon header for the same ledger. It checks the pinned contract code, native asset, accounts, policy, balance and previous receipts. Funding requires code and instance lifetimes through the claim cutoff plus 120,960 ledgers. Either lifetime being unknown or short blocks funding. A changed account, unavailable provider or stale observation can stop review. The browser does not extend storage automatically.

New round-page state reports use version 2 and identify the Testnet RPC reader. Older version 1 files retain the original fixed Gateway text, including the documented 3GRY exception. Importing either version verifies accounting consistency only. A file cannot establish its origin, current eligibility, ledger-entry inclusion or control of a wallet.

## Check a split vote

[O3E3](https://roundclose.dolepee.com/evidence/o3e3/) used the [published independent review workflow](https://github.com/dolepee/roundclose/tree/b9d1ee016a4b4be38ee54ca43a1e512ca4f3b994) on Stellar Testnet with Varial. One operator used the same Chrome profile for the sponsor and three different reviewer accounts. The sponsor signed only creation and funding. Reviewer A relayed all four claims. Recipients did not sign.

1. [During the tie](https://roundclose.dolepee.com/compare/#change-preset-o3e3-split) the tally stayed 1–1. DJBF received 0.4 and RTIM received 0.2 test XLM. EREN’s disputed 0.3 remained in the pool.
2. [C’s rejection](https://roundclose.dolepee.com/compare/#change-preset-o3e3-vote) made two rejections. Paid stayed at 0.6. The [original policy](evidence/o3e3/intended-policy.json) capped DJBF at 0.5. That left room for a 0.1 bonus. RTIM became eligible for the other 0.2. The vote itself transferred zero.
3. [Two bonus claims](https://roundclose.dolepee.com/compare/#change-preset-o3e3-bonuses) took DJBF to 0.5 and RTIM to 0.4. EREN received zero. The [report at ledger 6,518,038](evidence/o3e3/after-close.json) shows 0.9 paid and zero refunded or remaining. [A closed the empty pool at ledger 6,518,036](https://horizon-testnet.stellar.org/transactions/ac32352b9a3d2884e4474d1ac584bbc3dad2c4c81f43adccebeb0a014f09f586).

The [transaction index](evidence/o3e3/receipt-index.json) lists the source accounts, fee charges and transaction hashes in order. A report captures a later balance check. Use the individual receipts for transaction times. To check the deciding vote offline, export its comparison and run the following command with the downloaded file as the last argument.

```sh
node app/operator-state-change-build.cjs --verify evidence/o3e3/after-clear-awards.json evidence/o3e3/after-tie-break.json changes.json
```

This comparison checks consistency with the supplied reports. It cannot establish whose hands controlled the wallets or prove ledger inclusion.

## Check the rejection and bonus

[JDBS](https://roundclose.dolepee.com/evidence/jdbs/) used the [published round workflow](https://github.com/dolepee/roundclose/commit/106b88a1b66f297d21b70cf54a7aa8d56ee3c398) with native test XLM and Varial. The sponsor funded 0.9. Reviewer A relayed all three payments to the fixed beneficiaries. One operator controlled the sponsor and two voting accounts. There was no sponsor signature after funding.

1. **Check early payments.** The [index](evidence/jdbs/receipt-index.json) shows DJBF and RTIM received 0.4 and 0.2 respectively, 37 and 20 ledgers before reviewer A voted. [Compare the votes](https://roundclose.dolepee.com/compare/#change-preset-jdbs-votes). Two distinct rejections changed eligibility from zero to 0.3 while total paid stayed at 0.6.
2. **Recalculate the split.** Open the [intended policy](evidence/jdbs/intended-policy.json). With the original cap of 0.5, DJBF had room for only 0.1 on top of its 0.4. The other 0.2 became available to RTIM. EREN received zero. If only the cap had been 0.6, DJBF and RTIM would have been eligible for 0.2 and 0.1 bonuses respectively. That hypothetical moves one third of the held amount. No new policy was applied.
3. **Check who received money.** The [bonus transaction](https://horizon-testnet.stellar.org/transactions/1a809b9c4859cf9a66ebc71519d3084f10072091325dfd4d36f232098cd1e150) paid RTIM. Reviewer A paid only the fee. [Compare the two reports](https://roundclose.dolepee.com/compare/#change-preset-jdbs-bonus) or open [Check my role](https://roundclose.dolepee.com/policy/#jdbs), choose Recipient 3, check the address and compare. RTIM received 0.4 in total across two separate claims.

A separate [close comparison](https://roundclose.dolepee.com/compare/#change-preset-jdbs-close) shows recipient payments holding at 0.8. Reviewer A paid the close fee. The sponsor received the remaining 0.1 at ledger 6,508,258, after the inclusive claim cutoff of 6,508,103. The [state report at ledger 6,508,266](evidence/jdbs/after-close.json) attributes this refund to the unclaimed portion of DJBF’s award. DJBF kept the 0.4 it received earlier. The pool ended at zero.

### Reproduce the check without a wallet

After installing dependencies and building the static site as described in [README](README.md#reproduce-without-a-wallet-or-funds), run the following from the repository root. Save the **Download changes JSON** file from the [bonus comparison](https://roundclose.dolepee.com/compare/#change-preset-jdbs-bonus) as `changes.json` for the last command.

```sh
node --require ./qa/Loopback-Only.cjs --test qa/round-jdbs.test.cjs
node app/recipient-award-build.cjs --verify-state cloudflare-dist/reports/jdbs/notice-3.json evidence/jdbs/after-close.json
node app/operator-state-change-build.cjs --verify evidence/jdbs/after-votes.json evidence/jdbs/after-bonus.json changes.json
```

The checks reproduce the policy, allocation, receipt references and dated state changes. They do not authenticate an imported file or establish ledger inclusion, ownership or current eligibility. For independent transaction checks, compare the public hashes, fee payers, methods, fees and effects with Horizon while Testnet history remains available. State reports are separate observations taken after each action. Public downloads omit the signed envelopes and private round handoff.

## Check the public round

[SBWD](https://roundclose.dolepee.com/evidence/sbwd/) used the [public round page](https://roundclose.dolepee.com/round/) with Varial on Stellar Testnet. The operator used seven distinct public addresses and controlled the sponsor and two voting accounts. The first claim reached DJBF 34 ledgers before reviewer A voted and 54 ledgers before reviewer B voted. These intervals describe this run only.

[The two approval votes](evidence/sbwd/receipt-index.json) moved no funds. Reviewer A submitted both claims and paid their network fees. Only the fixed recipients received awards. After ledger 6,497,490, reviewer A called close at ledger 6,499,623. The contract returned 0.2 to the original sponsor. The separate report at ledger 6,499,625 shows zero remaining.

1. Download the [public policy](evidence/sbwd/intended-policy.json) and the [state report](evidence/sbwd/after-close.json). In [Check my role](https://roundclose.dolepee.com/policy/#open-plan), open the policy, choose Recipient 2, check the address, then open the state report and compare. Verify that the contract ends in SBWD and that EREN received 0.3. Check the full transaction hash separately.
2. Download [after votes](evidence/sbwd/after-votes.json) and [after awards](evidence/sbwd/after-awards.json). Open [Compare settlement reports](https://roundclose.dolepee.com/compare/), expand **Compare my two reports** and choose the files in that order. Only EREN’s row changes. The paid amount increases by 0.3 and the remaining commitment decreases by 0.3.
3. Compare the after-awards file with [after close](evidence/sbwd/after-close.json). Paid to recipients stays at 0.7. RTIM’s row attributes 0.2 to the sponsor refund. RTIM received zero.

To reproduce a downloaded comparison, save it as `comparison.json` and run this command from the repository root with the same policy and observation.

```sh
node app/round-file-check.cjs CALZ6YTFTLILJN2BVPS55AV2SRBMTJ4Q6XI3QCENNRDW4PLJTGQOSBWD evidence/sbwd/intended-policy.json evidence/sbwd/after-close.json comparison.json
```

The public policy reproduces the reviewed plan using the original roster and applied ledger dates. The transaction index lists saved Testnet results. You can compare the hash, source, effects and fees with Horizon while records remain available. The downloaded policy alone cannot prove when it was made. The state files and comparison alone cannot establish inclusion, current eligibility or wallet ownership.

Keep your original plan and policy to reproduce the exact statement. The shared round file removes entered labels and normalizes formatting. Reopening it can change the progress digest even when the contract, receipts, fees and state report match. Check those particulars separately.

The browser checks the state again before signing and sending. It may wait up to four seconds within each check to reduce reads across a ledger boundary. The interval is a timing hint. The RPC head can advance during a read. RoundClose still requires the original ledger number, matching header bytes, hash and close time from the selected RPC record and Horizon. A stale or inconsistent observation stops the check. If a check fails, look up the original hash before taking further action. SBWD completed on the [earlier production build](https://github.com/dolepee/roundclose/commit/2d94e4cdc4216579b9d6f4c8f86b4589229a1105). JDBS used the later release. A completed check does not establish a speed or reliability improvement.

## Review a three-recipient Testnet plan

On the static site, use [Workspace](https://roundclose.dolepee.com/workspace/) to enter a native test XLM plan. Give the sponsor, three reviewers and three recipients distinct public accounts. Hold recipient 2. Validate the changes and choose **Review this plan** under **Save or reopen a practice plan**. Or [open a saved plan](https://roundclose.dolepee.com/workspace/#round-review). Use a separately saved intended policy to compare terms if you have one.

Choose the same sequence and claim fee payers as the organizer. For approval, the review expects claims by recipients 1 and 2 or their relayer. For rejection, the review expects the first and third clear awards and the selected bonus claims. Any unused eligibility lasts through the cutoff. The plan does not change contract rights.

For a round already underway, expand **Resume from receipts**. Enter the complete Testnet contract address from your records. Choose original successful Stellar RPC getTransaction JSON files in order from creation, or the corresponding receipt set, plus a separately exported state-only report at or after the last receipt. Each result must include the signed envelope, result and transaction metadata. A transaction list, notice or policy comparison cannot substitute for the original records.

The review checks transaction bodies, signatures, amounts, destinations, votes, fees as reported and the state after each step. It matches the final step against your state report. The browser exports a read-only summary with file digests and no transaction envelopes. With matched receipts and state, **Save round statement** creates a printable HTML file with public addresses, amounts and fees. Open it offline. Paste the full transaction hash to locate a recorded action. If the hash is missing, check the original transaction and current contract state before taking any action. Never infer failure or send again from a missing match. Only deliberate clicks on Testnet record links open Horizon. Keep the exact input files privately so someone else can reproduce the result. These records cannot establish ledger inclusion, wallet control or the latest eligibility. This Workspace review only checks files. For wallet actions, open [Run a Testnet round](https://roundclose.dolepee.com/round/).

## Follow the second approval round

[Open the separate 3GRY record](https://roundclose.dolepee.com/evidence/3gry/) or [read the 7 transaction references](evidence/3gry/receipt-index.json). At ledger 6,490,884, recipients had received 0.7 from a 0.9 test XLM pool. The [closing receipt](https://horizon-testnet.stellar.org/transactions/6bfe6037b9c4a4ddc428d7f5c52983206d6106c5c1bdfd7586924d20d33d9e6f) shows the unclaimed 0.2 returning to sponsor NO2R, leaving zero.

[DJBF received 0.4](https://horizon-testnet.stellar.org/transactions/cfa5b88624a0d94b4f7df90deb96798f5dc860bae0f607b2a8653ae7c1f9b6dd) before either reviewer voted. [Reviewer A](https://horizon-testnet.stellar.org/transactions/715087e2951f34d1de853966412ad5b7ad1963c4cb9d0833d32e3909738b10be) and [Reviewer B](https://horizon-testnet.stellar.org/transactions/b75dcf93009fc21494195ecd9a052bb31ae5dfb6c5a4f8c017d24c12f772b56b) each cast one approval with no transfer. A relayed [the 0.3 payment to EREN](https://horizon-testnet.stellar.org/transactions/9f29979dab13d0b3bfe83dc3b0d431790cbdc13aeaff3497b3530103709a3556). The contract fixed both recipients. The seven indexed 3GRY transactions show sponsor NO2R as transaction signer for creation and funding only; the subsequent votes, claims and close were signed by the reviewer fee payers. A paid the network fees for both awards. The operator used a private local interface with Varial. This run establishes no public signing workflow or ownership of the recipient wallets.

### Check your role and reproduce a comparison

1. On the static site, open [Check my role](https://roundclose.dolepee.com/policy/#open-plan), load [the intended policy](evidence/3gry/intended-policy.json), select Recipient 2 and check the role.
2. Choose **Open a state report**, load [the separate state report](evidence/3gry/after-close.json), check the contract address, and select **Compare policy to selected observation**. The report attributes 0.3 test XLM to EREN.
3. Save **Download comparison packet JSON** as `comparison.json` in the repository root. With the pinned dependencies installed, run this from that directory.

```sh
node app/round-file-check.cjs CCU5KVLESVRV3Y3MPA3POOA4SCIGWMEJHXBZVLLGADHU7PJXUUEL3GRY evidence/3gry/intended-policy.json evidence/3gry/after-close.json comparison.json
```

The verifier must return `comparisonReproduced` as true at ledger 6,490,884. It recomputes the file from the separately selected policy and report. Never extract the source report from the comparison you are trying to check. A consistent file cannot authenticate a payer or prove ledger inclusion. Use the separate original transaction links to check the actual transfers. The stored version 1 report has a fixed Gateway label. This round used Stellar Testnet RPC and Horizon. Its retained version 1 bytes and digests are preserved. The [dated independent Horizon readback](evidence/3gry/HORIZON-READBACK-20261228.md) supplies the separate provider-labelled receipt witness; it does not prove contract state inclusion.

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

In the five indexed SBR7Q transactions after funding, the operator-controlled reviewer accounts were the transaction signers and fee payers; neither the sponsor nor recipients supplied a further transaction signature for those operations. See [recorded fees for both runs](#recorded-network-fees). This is a statement about these recorded rounds and their actor roles, not about all off-chain message signatures, future versions or every deployment prerequisite.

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
| [Stellar Disbursement Platform](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform/admin-guide/overview) | CSV bulk payouts, payments to existing wallets before all recipients onboard, wallet/recipient onboarding and operational workflows. | The documented [organization configuration](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform/api-reference/get-organization-info) and [distribution capabilities](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform/api-reference/get-distribution-wallet-capabilities) support multi-user approval and role-dependent pause/cancellation/retry controls. It is broader than RoundClose. A fixed one-hold branch allocation and predetermined residual refund are a different, narrower contract objective; these controls are not asserted to be unavailable in an SDP extension. |
| [Trustless Work multi-release](https://docs.trustlesswork.com/trustless-work/introduction/technology-overview/escrow-types) | Independent milestones isolate a hold. A release signer and dispute resolver have distinct roles. | A custom workflow could match the policy. Specify release authority, rejection allocations and timeout refunds. |

[Gitcoin GR15](https://gov.gitcoin.co/t/proposal-ratify-the-results-of-grants-round-15-and-formally-request-the-community-multisig-holders-to-payout-matching-allocations/11593) describes individual payments pending checks. Its [ratification discussion](https://gov.gitcoin.co/t/proposal-remove-ratification-requirement-for-gitcoin-grants-round-results/19068) addresses delays. RoundClose fixes the reallocation rule at funding, including where excess goes when a cap binds. Related workflows include [Trustless Work V2 Testnet](https://www.trustlesswork.com/escrow-times/news-v2-testnet) and [Boundless grants](https://boundless.userjot.com/updates/p/grants-on-boundless). The [real 2025 Stellar-funded matching round and its scaled historical Testnet replay](docs/giveth-settlement-benchmark.md) give a concrete small-cohort use case. Documentation and retrospective arithmetic do not establish buyer demand, cost or speed advantage. No competitor fees, latency or throughput were measured.

### HISTORICAL TESTNET · Separate RCUSD rejection

The [source-linked Giveth comparison](docs/giveth-settlement-benchmark.md) validates all 16 positive published award amounts and all 12 nonzero additional amounts at displayed cent precision after scaling, with four one-cent differences in displayed final totals explicitly retained. It is a retrospective comparison, not a new live replay or adoption claim.

The [18 December archive](evidence/rcusd-dec18/README.md) covers self-issued test RCUSD, separate from native XLM and USDC. Fifteen clear payments totaling 48.58531 preceded two reject votes. Twelve fixed bonus credits added 1.41469 for **50 paid, zero refunded and zero committed remainder**. One recipient reached the 5 RCUSD cap with 4.98793 plus 0.01207. The other eleven credits shared 1.40262. Three already capped received zero bonus. The disputed recipient received zero.

The archive reported 38 successful receipts. A supplemental check matched 28 of 32 targeted signed envelopes. Four were unavailable. The [public projection](evidence/rcusd-dec18/proof.json) supports allocation checks, with no separate close proof or current-state verification. The [dated payment-effect readback](evidence/rcusd-dec18/HORIZON-READBACK-20261228.md) separately checks 30 retained receipt/effect projections; it is not a refreshed signature or close-out proof.

Recheck offline with `node --test qa/matched-settlement.test.cjs`.

## Contract and native action code

The original Rust contract and native harness are in `baseline/`. The SHA256 of `baseline/src/lib.rs` exactly matches the in-window [18 December source commit](https://github.com/dolepee/roundclose/commit/abb0f5488747f52646f6af54350799b599ad575a). Soroban SDK 25.1.0 and the source/dependency locks are pinned.

On 1 January 2027, four clean Linux builds reproduced the retained Testnet contract byte for byte. The 26,671-byte output matched SHA-256 `23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2`. The first rebuilt module passed all five unchanged native Soroban tests. Four Rust payout math tests also passed. The earlier Rust 1.96.0 and 1.96.1 builds differed, even when a path remapping produced the correct length. The [comparison report](CONTRACT-REPRODUCTION.md) retains those results alongside the [Linux recipe](tools/reproduce-observed/README.md).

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

Tests cover receipt and canonical state replay, deterministic allocation, malformed inputs, immutable policies, approval/rejection/timeout and close, boundary controls and the browser bundle.

**Hosted checks.** The [29 December 2026 product release check, run #12](https://github.com/dolepee/roundclose/actions/runs/52587096980) for [`e89bbaa`](https://github.com/dolepee/roundclose/commit/e89bbaa0f6789554cc089e929a677fc3a660c04e) passed all 368 tests (291 application, 5 cutoff, 16 historical and practice, 56 Pages). The contract source-input check and a fresh static build also passed. The [workflow at that commit](https://github.com/dolepee/roundclose/blob/e89bbaa0f6789554cc089e929a677fc3a660c04e/.github/workflows/offline-checks.yml) shows the exact commands. These offline checks do not verify live wallet interoperability, chain submission or byte-identical rebuilt WASM.

Historical counts (90 Node, 15 static/browser, 19 HTTP walkthrough checks) apply to an earlier release. An earlier December 28, 2026 18:40 UTC local qualification reported 161 app tests and 35 Pages tests (196 total), separate clean 50-file build, Chromium and Playwright WebKit checks at widths 1440, 390 and 320, plus no-JavaScript fallback; signed-out source and site checks were recorded at 19:05 UTC. Keep that browser qualification distinct from the later CI job. Re-run the [documented commands](README.md#reproduce-without-a-wallet-or-funds) for the actual counts on the commit under review.

For a fresh static build, run `npm run build:pages` once. Run `npm run test:pages` against that build. See [release verification and alternate runtimes](HISTORY-IMPORT.md#product-qualification-and-alternate-runtimes).

### Recorded closed-round refusal

The recorded closed-round guard observation at ledger 6456389 (26 December 2026, 17:20 UTC) is separate from the seven receipts: one actual, unsigned duplicate-claim simulation returned `Denied::State` (code 3), with observed entries unchanged and no signature, submission or fee. This is not a current live check or a live rejected-vote proof.

A separate actual isolated Chrome browser qualified the same one-shot unsigned check with normal cross-origin access at ledger 6458171 (19:48 UTC), no wallet, fee or submission.

On the public inspector, **Run live unsigned guard check** is a fixed SBR7Q-only manual check, one attempt per page visit, no auto retry or transaction export. If the provider refuses access or public entries do not reconcile, use recorded evidence.

That historical refusal check used a loopback origin. SBWD separately exercised the public origin.

**Closed-round guard.** On 29 December 2026 at 13:09 UTC, the [production inspector](https://roundclose.dolepee.com/inspect/) returned the expected State refusal (code 3) for a duplicate SBR7Q claim. A single click on **Run live unsigned guard check** in signed-out Chrome produced a pre-check, simulation and post-check at ledger 6,505,217. The observed entries stayed unchanged. No wallet, signature, submission or fee was involved.

### Optional provider check

**One-command optional fresh check** (requires official provider access):

    npm run verify:sbr7q

It replays the pinned recorded receipts and compares seven exact Horizon transaction records (hash, success, ledger, fee, timestamp, source, operation count, envelope and result XDR text digests), then compares a fresh Gateway state whose header is cross-checked with Horizon. Returns MATCH, MISMATCH or UNAVAILABLE; non-MATCH exits nonzero. No retry, signing, wallet or chain write. Historical event/native transfer verification comes from the pinned XDR replay, not from fresh Horizon metadata. The state read is not a cryptographic ledger-entry inclusion proof. Testnet history and provider availability may change; the offline packet remains distinct.

A single independent bounded live run on 26 December 2026, 13:58:58–13:59:00 UTC returned seven of seven Horizon receipt matches and state MATCH at ledger 6453975, header `bfe137e4983d693fe221f7002caf8e65bd1d8315a65f3562674783779fc3ffa0`, zero native balance and zero surplus.

It used SDK 17.5.0 and native fetch with an existing historical dependency installation (Axios 1.20.0, not the active lockfile's 1.22.0). The exact current lockfile-version installation was separately used for offline tests (SDK 17.5.0, Axios 1.22.0, semver 7.8.6). The live observation is not a promise of future results or a clean-lock live replay.

## Recorded network fees

The table covers fees charged from contract creation through close in five recorded native XLM rounds on Stellar Testnet. Post-funding fees include claims, votes and close. The pool is the grant budget. Fees are separate. These totals exclude original WASM upload and provisioning of role accounts. Practice, unsigned estimates and the older issued RCUSD example are outside this table.

| Recorded round | Committed test XLM | Creation fee (test XLM) | Funding fee (test XLM) | Post-funding fees (test XLM) | Total fees (test XLM) |
|---|---:|---:|---:|---:|---:|
| [SBR7Q — 25–26 Dec](evidence/sbr7q/index.json) | 0.9 | 0.0521868 | 0.0103077 | 0.0031934 | **0.0656879** |
| [3GRY — 28 Dec](evidence/3gry/receipt-index.json) | 0.9 | 1.1633212 | 0.0154690 | 0.0031934 | **1.1819836** |
| [SBWD · Public site](evidence/sbwd/receipt-index.json) | 0.9 | 0.2023572 | 0.015665 | 0.0031934 | **0.2212156** |
| [JDBS · Public site](evidence/jdbs/receipt-index.json) | 0.9 | 0.2866065 | 0.0145544 | 0.0039963 | **0.3051572** |
| [O3E3 · Public site](evidence/o3e3/receipt-index.json) | 0.9 | 0.2679753 | 0.0168784 | 0.004752 | **0.2896057** |

The three approvals each used seven transactions. JDBS records 8 and O3E3 records 10. **3GRY was the outlier.** Creation alone cost 1.1633212 test XLM, more than the 0.9 test XLM pool. The receipts record the charge but do not establish why it was higher. These observations establish no general cost advantage or mainnet price. Check a fresh estimate, both storage lifetimes and each account’s budget.

In the limits below, the guide refers to the original fixed sequences. The separate [Independent review mode](#check-a-split-vote) supports a tie for a new round.

The build identity note below records the December comparisons. The [January reproduction](CONTRACT-REPRODUCTION.md) establishes a matching build recipe. The identity of the historical builder remains unverified.

## What is not claimed

- **Live product boundary.** SBWD records 7 transactions in the three-recipient approval workflow. The 2–16-recipient practice planner, historical examples, role check and inspector cannot spend funds. JDBS records 8 native Testnet transactions with one bonus claimed and the other returned to the sponsor at close. The nine-step rejection with both bonuses claimed has offline coverage only. Split votes, expiry and other claim orders are outside the guide.
- **State boundary:** the inspector reconciles Gateway-reported accounting and cross-checks a canonical Horizon/RPC header; it does not cryptographically prove ledger-entry inclusion. Uncommitted native surplus is displayed separately, never paid/refunded by the round; no rescue function exists. Provider outages or mismatches withhold the result.
- **Production limits:** the preserved Soroban source emits no dedicated round events (native token transfer events remain available); its coarse Denied errors and constructor-only TTL extension need richer monitoring and lifetime maintenance for production. It is not a production audit or stablecoin/bridge product.
- **People and market:** no reviewer-fairness result, real-world adoption or measured throughput/cost advantage is claimed. JDBS records a native XLM rejection on Stellar Testnet with operator-controlled reviewer accounts. SBR7Q records approval. The separate Dec18 issued-test RCUSD historical companion records rejection and capped redistribution, with explicitly scoped archive and supplemental receipt verification.
- **Build identity:** fresh Rust builds did not reproduce deployed byte identity; the exact retained deployed WASM was tested directly. See the reproduction report above.

Historical timeout and ordinary funding evidence remain linked from [Evidence](https://roundclose.dolepee.com/evidence/) and [source history](HISTORY-IMPORT.md#historical-testnet-material). Testnet history can expire or reset; never use fixture addresses with real funds.

## Genuine source history and release provenance

The [Full Orbit submission window](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) runs from 14 December 2026 to 1 January 2027 at 17:00 UTC after the extension. Original source commit: 18 December; imported genuine development lineage: 18–21 December; reviewed public releases: 24 and 26 December; completed SBR7Q lifecycle: 25–26 December. The reviewed import preserves actual source history with privacy redactions, so reconstructed commit IDs differ. [History details, older receipts and release verification](HISTORY-IMPORT.md).

The solo project used AI-assisted development and separate automated evidence reviews. Only work from the extended Full Orbit submission window is intended for judging.
