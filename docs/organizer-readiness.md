# Organizer readiness: before and after funding

[Back to RoundClose](../README.md) · [Detailed product guide](../DETAILS.md) · [Real grant-settlement case](giveth-settlement-benchmark.md)

RoundClose's narrow promise is fixed settlement rules after funding. That promise makes address and policy readiness especially important. This is an operator checklist, not an automated product verification or production approval.

## Before committing

- **Match the intended sequence.** Browser practice supports 2–16 recipients. The guided native Testnet workflow covers three recipients with the second award held. Confirm the planned votes, which claims may remain open and who pays each fee. Share the full contract address and any rejection sequence code separately from the round file. People may decide differently. A new outcome requires inspection before further action. [Check the payout examples](../DETAILS.md#rejection-sequences).

- **Confirm scope.** Use a single intended cohort of 2–16 recipients with only one award pending review. Amounts, cap, explicit eligibility and deadline are already agreed. Two or more simultaneous disputes, a changing recipient roster or a need for arbitrary reallocation are out of scope.
- **Confirm destination readiness with each recipient.** Ask recipients to confirm their own direct, usable public Stellar receiving account on the specific network and asset. The current intake checks canonical account addresses and roster distinctness; that does not confirm account existence, control, trustline, signer weight or ability to receive funds. A live availability/receipt check is separate. Do not include exchange deposit accounts that require a memo, unconfirmed addresses or recipients needing subsequent address replacement. RoundClose fixes destinations once funded. Do not use sample addresses for real money.
- **Confirm asset and network.** The supported public inspector and current native lifecycle use XLM on Stellar Testnet. Native XLM has no trustline requirement. An issued asset's exact issuer and trustline would need separate verification; the RCUSD fixture is a historical self-issued test token, not production USDC support.
- **Confirm roles.** Sponsor, three reviewer accounts and recipients must have the required distinctness and planned fee payers. The operator should independently confirm the intended reviewers' authority and agree how disputes are decided. Account distinctness alone proves neither human independence nor fairness. [Role lookup and optional message check](../DETAILS.md#check-the-intended-policy) do not grant authority.
- **Review the policy independently.** Before funding, compare the current cap with one alternate on the same validated roster in Workspace. Check which rows gain or lose rejection bonus, which base amounts stay fixed, approval eligibility and the unresolved-hold refund. A valid policy distributes the entire rejected hold; an unclaimed amount at close is different. The preview does not change the saved terms. Deliberately validate and save only the cap the committee selects. Export that intended policy, check it against the original award schedule, and separately confirm recipient order, deadlines and the fixed sponsor refund. A matching artifact proves matching fields, not advance agreement or who approved the file. [Practice example](giveth-settlement-benchmark.md#counterfactual-cap-comparison-before-funding) · [Recorded JDBS bonus calculation](../DETAILS.md#check-the-rejection-and-bonus).
- **Budget actual costs and lifetime.** Confirm exact network fees, storage/lifetime estimates, contract buffer and fee-payer funding before a separate live deployment. Observed full-round fees differ sharply across [the recorded native Testnet rounds](../DETAILS.md#recorded-network-fees). do not treat a historical amount as a current estimate. Constructor-only TTL maintenance is a documented production limitation.

## While the round is open

- Provide each recipient the correct actual contract/account and an award notice; never ask for a private key or rely on an example address.
- Track the observed ledger and deadlines, actual claim, decision and close receipts, plus any failed or unavailable read. A state-only export is not a signed transaction receipt or a current entitlement guarantee.
- Assign actual fee-paying actors and responsibility for manual claim, review, expiry and close calls. No timer executes the contract on its own. In the historical examples the reviewer fee payers signed the later operations. The sponsor and destination cannot be changed by the funded contract.
- If an operation cannot be confirmed, reconcile the original transaction and state before any new action. A missing report or stale/unavailable provider response does not establish failure.
- Keep signed envelopes and internal approvals private; publish only appropriate public records and the minimal information needed. An address in a public record is not a personal identity.

## Close and reconcile

After the exact claim cutoff, a permitted fee-paying caller must close. Check the fixed sponsor refund, recipient-level paid/unpaid accounting and zero committed remaining; distinguish unsolicited deposits from the committed pool. Save the exact transaction references, source state, and JSON/CSV or printable statement. The contract has no rescue action for unsolicited surplus.

## Why this checklist exists

In the [2025 Stellar-funded matching round](https://forum.giveth.io/t/stellar-community-launch-qf-round-results-wrap-up-august-19-september-2-2025/2095), organizer updates described missing issued-asset trustlines and corrected payout addresses; in [October 2026](https://forum.giveth.io/t/stellar-community-growth-qf-round-results-september-21-october-4-2026/2292) payout address and exchange memo validation were explicitly requested. A fixed settlement contract should not be funded until these receiving-account uncertainties are resolved. For broad onboarding, existing tools such as the [Stellar Disbursement Platform](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform/admin-guide/overview) offer well-established operational workflows. RoundClose's intended role is a narrowly scoped settlement layer, not a replacement for those systems.
