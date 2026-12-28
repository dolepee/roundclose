# 3GRY · Independent public Horizon readback, 28 December 2026

This supplements, not replaces, the five original pinned 3GRY files. Original deposit, settlement and close dates remain 28 December. It is a **dated public Stellar Testnet observation**, not a new round or payment.

**Result:** all seven exact public transaction records were retrieved. Independent offline reconstruction verifies the seven envelope hashes and source-account signatures, actual successful result XDR and all reported fees, deployed contract ID from the signed constructor, pinned WASM hash, exact policy, invocation names/indices and the two distinct approval actors. The Horizon effect projections independently match the 0.9 XLM funding and the 0.4 + 0.3 XLM recipient payments and 0.2 XLM refund to the original sponsor. The deployment and both vote records have empty asset-effect lists. The third designated reviewer did not vote. No sponsor transaction followed the funding transaction; the separate later public wallet challenge was a message, not a transaction.

| Verified representation | Count |
| --- | ---: |
| Exact signed envelope hashes and source signatures | 7 |
| Successful result XDR and fees | 7 |
| Public Horizon effects lists | 7 |
| Native transfer pairs | 4 |
| Public approval-operation projections | 2 |

- [Intended policy](intended-policy.json), [recorded receipt index](receipt-index.json), [final state report](after-close.json)
- [Dated Horizon witness](horizon-observation-20261228.json) SHA256 `ea10a9fba60350fc0cc8bbe3de800c51fba768d95439fe7618d2a7c27c2115d7`
- [Payout to DJBF](https://horizon-testnet.stellar.org/transactions/cfa5b88624a0d94b4f7df90deb96798f5dc860bae0f607b2a8653ae7c1f9b6dd/effects)
- [Payout to EREN](https://horizon-testnet.stellar.org/transactions/9f29979dab13d0b3bfe83dc3b0d431790cbdc13aeaff3497b3530103709a3556/effects)
- [Sponsor refund, no payment to RTIM](https://horizon-testnet.stellar.org/transactions/6bfe6037b9c4a4ddc428d7f5c52983206d6106c5c1bdfd7586924d20d33d9e6f/effects)
- [First approval operation](https://horizon-testnet.stellar.org/transactions/715087e2951f34d1de853966412ad5b7ad1963c4cb9d0833d32e3909738b10be/operations), [second approval operation](https://horizon-testnet.stellar.org/transactions/b75dcf93009fc21494195ecd9a052bb31ae5dfb6c5a4f8c017d24c12f772b56b/operations)

## Reproduce

With the repository's locked dependencies installed, run from the root:

```sh
node evidence/3gry/verify-horizon-observations.cjs
node --test evidence/3gry/verify-horizon-observations.test.cjs
```

No network, credentials or wallet are needed. The verifier checks the companion's exact SHA256, original index and policy pins, selected-response digests and the scope noted above. It also checks the separate historical RCUSD companion.

Optional **one bounded fresh historical read** (up to 16 exact GET requests; stops immediately on the first discrepancy or unavailable result, never retries):

```sh
node evidence/3gry/verify-horizon-observations.cjs --fresh 3gry
```

It compares selected stable public fields against the recorded witness. It does not obtain transaction authority or simulate, sign or submit. A fresh failure does not invalidate the recorded snapshot by itself. Do not submit retained signed envelopes; these records are for inspection only.

## Source and limits

Observed 28 December 2026, 19:42–19:45 UTC, through the public Horizon Testnet transaction, effects and operation URLs in the file. Eight selected responses were retained from direct HTTPS; the remaining eight read-only responses were visible in an ordinary browser after direct requests timed out. Each retained observation has its method, time, selected-data SHA256, and exact public URL. Direct-HTTP response byte digests are retained when available; browser-visible JSON projections have a null raw-response digest. These are verified selected projections, not complete raw server bodies. No private owner archive, secrets, credentials, private wallet data or private signing material was used. The signed envelope bytes were already public in the original completed Testnet records.

Horizon provides the actual public transaction/result XDR and separately reported effects. This witness does not have RPC result-meta XDR or an independent ledger-entry inclusion witness; it does not assert that effects are cryptographically authenticated by the result XDR. It proves no new/current state, customer adoption, human reviewer independence, recipient key control or authority to dispatch. The previous final state report is separate. Its version 1 source field uses a fixed Gateway label; this particular round used Stellar Testnet RPC and a matching Horizon ledger header. No claim of public settlement follows from this witness or from the separate wallet message check. The pinned deployed bytecode hash comes from the signed constructor; fresh source-to-WASM byte reproduction remains unverified as explained in the repository's contract reproduction document.
