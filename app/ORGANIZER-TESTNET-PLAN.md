# Custom organizer handoff on Stellar Testnet
The worksheet validates and previews an entered grant list without a wallet.
Fictional example drafts are never valid for live planning. Local preview
still does not contact Stellar by default.

The opt-in handoff is loopback only. Run the integrated server with
`ROUND_ENABLE_TESTNET_READS=1 ROUND_ENABLE_ORGANIZER_HANDOFF=1 node app/server.cjs`.
Use the organizer worksheet with public addresses, a canonical Testnet RCUSD
asset contract for the specified issuer, and a single held row. Keep the
saved draft JSON private; labels are not on-chain terms. Before the first
attempt generate one fresh salt, for example
`node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
Save that salt alongside the exact draft and do not generate a replacement
because RPC is slow or an earlier receipt is not yet visible.

1. **Check deploy.** Reads the current pinned WASM, canonical issued asset,
   chain storage horizon and fee/asset readiness. Checks the exact constructor
   operation by unsigned simulation. A missing live entry by itself proves
   nothing about the archive. The operation fails closed unless the current
   Testnet simulation agrees and needs no restoration. This emits a
   deployment operation, not a signed transaction or even an envelope.
2. **Check fund.** Provide the original deployment transaction hash. It must
   be a confirmed successful, single-operation sponsor transaction that creates
   the exact derived contract with the exact pinned code and policy. The
   independently read instance must still be unfunded and untouched. Only then
   prepare the separate parameterless `fund` operation.
3. **Attach receipts.** Provide both successful hashes and the same saved
   draft and salt. The funding envelope must call only the expected contract
   and exact action under the same sponsor. Current pinned code, asset,
   immutable policy, calculated allocations, funded state and receipt timing
   must reconcile. The board is a snapshot, not a proof that anyone was paid.

Only official Testnet reads and unsigned simulations are used. A fresh single
ledger view is required across the evidence reads. The funding check combines
its code, asset, account, and trustline evidence in one official request and
checks the ledger header and both unsigned simulations against that same head.
It retries only proven forward drift, at most four read-only attempts for the
same draft, salt and deploy receipt. Restoration, mismatched evidence, a denied
simulation or an over-budget fee still fail closed. No operation is broadcast. Current budgets require at least 0.1 spendable test XLM for each
participant. The organizer must also be able to cover the projected base fee
plus resource fee and still keep at least 0.1 test XLM after reserves and
liabilities. Deployment and funding each default to a 0.1 test XLM fee cap.
Only for an explicitly approved Testnet dry run, the operator can start the
local server with `ROUND_TESTNET_DEPLOY_MAX_FEE_XLM=4` (no more than 5).
This raises only the deployment simulation cap; the funding cap stays at 0.1.
The worksheet cannot change a cap. Neither a simulation nor this setting
authorizes any fee, storage renewal, sequence, signature or transaction. The planner refuses fee bump and multi-operation receipts to keep
the handoff narrow. Use no real funds, mainnet wallets or recipient contact data.

## Controlled next gate (not completed)
Local fixtures use synthesized receipts and SDK-encoded operations; they are
not transaction evidence. Before making a live claim, read the official RPC
against a newly prepared test-only organizer and a different synthetic grant
list. Recheck the one-operation simulation immediately before separately
authorized wallet review. Confirm deploy independently, reconfirm code,
state and fees, fund in a second separately authorized Testnet transaction,
then reconcile both receipts. Stop on any non-confirmation or identity
mismatch. Don't try mainnet, assume missing receipts permit retry, or use
fixture archive evidence as a substitute for a current Testnet read.
