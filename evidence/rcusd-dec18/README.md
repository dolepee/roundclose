# Historical rejection and redistribution — 18 December 2026

**Stellar Testnet · self-issued RCUSD (test units only) · recorded, not live**

This is a separate, earlier RoundClose test fixture. Do not combine its amounts with native-XLM results. RCUSD was a custom test-issued asset, not Circle USDC, redeemable money or a production asset.

## Judge overview

- One 16-recipient round committed exactly **50 test RCUSD**.
- All 15 clear awards, totalling **48.58531**, were paid before either reviewer vote.
- The held amount was **1.41469**. The archived policy used a **5 RCUSD** per-recipient cap.
- The first reject vote (ledger 6,312,164) left the held amount locked. The second reject vote (ledger 6,312,247) resolved the dispute. The two vote envelopes were independently checked against distinct configured reviewer accounts.
- Twelve fixed-recipient redistribution payments followed the decision (ledgers 6,312,256–6,312,286). One recipient's allocation reached exactly the cap; three recipients already at the cap received no redistribution. The disputed slot received none.
- **50 paid, 0 refunded, 0 committed remainder.** The recorded amounts were exhausted by payments; this is not evidence of a separate `close` transaction, current contract state or zero unrelated deposits.
- The retained WASM bytes hash to the same public RoundClose Testnet code pin: `23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2`. This does not imply that the current Rust toolchain rebuilds those bytes identically.

Round contract: `CBYRNERHHX2FCSTKASDQZIIMFTCBFYENDF2PUP46ZK73JIRUVOOKT7TN`

Test asset contract: `CDFBC4ID5DVSNQKZK757R2YCXXZDMCGNJMT44M7WUW5GSGEQS3MLHLYE`

## Evidence boundaries

1. The original December 18 archived official Stellar RPC verification reported **38 successful receipts**, including setup, deployment, funding, awards and two votes. Its retained verifier checked source signatures, exact transaction and result data, asset identity, distinct reviewer calls, fixed destinations and exact token transfer events. This is a contemporaneous archive verification report, not a new full RPC replay. The underlying private capture and verifier report are not included here.
2. A December 26 supplemental, read-only official Horizon check independently verified **28 of 32 targeted signed transaction receipts**: 14 clear claims, both reject votes, and all 12 redistribution claims. Each matched the archived transaction hash, ledger, success, source, result XDR and independently recomputed envelope hash/signature; the exact round and call arguments were verified. No sponsor signed these 28 receipts. The four unavailable requests were the WASM upload, deployment, funding and the first clear payout (slot 1); unavailable is not a contradiction. Horizon did not return result metadata, so this was not a fresh complete transfer-event audit. A separate successful final redistribution effect read matched an issued RCUSD debit and credit of **0.0631158**. No new transactions or signatures were made.
3. The unchanged December 18 public-safe projection below contains **30** settlement references: one funding, 15 clear, two votes and 12 redistribution payments. It preserves public round/asset identifiers and receipt hashes but not reviewer addresses, recipient identities, signed envelopes, raw receipts or private custody records. Reviewer labels are aliases. Its original offline verifier checks the exact pinned projection and arithmetic, not network authenticity or reviewer identity. The new supplementary standalone calculation independently re-derives all 16 capped proportional largest-remainder allocations from the recorded policy.

## Verify offline

Run both commands from this directory; Python 3 standard library only, no wallet, money, package installation or network.

```sh
python3 -B verify.py proof.json
python3 -B verify-capped.py proof.json
```

Expected: 15 fixed claims, two reviewer aliases, 12 redistributed credits, 50 test RCUSD, zero unexplained remainder; all 16 cap-allocation slots agree.

The safe projection's SHA-256 is `b5320b2f9427970a267da6b2142f1c62b18686616c62b780b4c704216f382a99`. It was copied byte-for-byte from the original archived safe candidate. See `ARCHIVE-README.md` for that candidate's original scope.

Public transaction links can be constructed from the exact hashes in `proof.json` using the official Horizon endpoint `https://horizon-testnet.stellar.org/transactions/<hash>`. For example, [first reject vote](https://horizon-testnet.stellar.org/transactions/04c3aa63e17cb9f7734d078645bb7c869b549b9ea838a6c68b11123cc5634181) and [second reject vote](https://horizon-testnet.stellar.org/transactions/56195860b570921a40fae98805c1c9494162bc7f5f60b7605afb46f46c4cbc47). Old Testnet history and provider access may disappear; a missing receipt is inconclusive. No signing is needed.

The separate native-XLM approval/refund and timeout/refund records, live native-XLM reader, and browser-local practice are different evidence categories. This fixture is not supported by the native-XLM live inspector.
