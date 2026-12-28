# Issued-test RCUSD · Independent public effect readback, 28 December 2026

**Separate historical record: 18 December 2026, 16 recipients, self-issued test RCUSD, not Circle USDC or native XLM.** The original [proof projection](proof.json) and archived evidence text remain unchanged. This supplemental dated check concerns all 30 indexed settlement references, not the original 38-receipt setup/history archive.

A bounded independent read of the public Horizon effects endpoints covered all 30 references, including the funding and first payout not accessible during the earlier supplemental review. The 28 transfer pairs matched the exact public test asset issuer, 16-recipient round contract and recorded amounts. Both reject vote operations were read; the effect lists were empty and the operations identify different source-account comparison labels and a reject method on the same round. All 12 bonus recipient comparison labels match their corresponding base recipients. The held row had no payout in this indexed record. The cap-binding recipient received 4.98793 + 0.01207 = exactly 5 RCUSD.

| Verified record class | Count or amount |
| --- | ---: |
| Public effects projections | 30 |
| Test asset transfer pairs | 28 |
| Reject vote operation projections | 2 |
| Funded | 50 RCUSD |
| Clear payments | 48.58531 RCUSD |
| Capped redistribution | 1.41469 RCUSD |
| Total paid across the listed transfers | 50 RCUSD |
| Committed remainder by indexed arithmetic | 0 RCUSD |

The separate [dated witness](horizon-effects-observation-20261228.json) retains the exact public reference URL and selected response projection per read. SHA256: `90cf1fe8eebad1b736a2291e7c490dc215e1af5e4d97eb81a2947e1b47054636`. Participants' public account addresses are replaced with deterministic SHA256 comparison labels to preserve the prior archive's choice not to list participant identities. These labels are not anonymity; the original Testnet transaction links disclose public accounts.

- [Funding effects](https://horizon-testnet.stellar.org/transactions/b369448490791d418d9e06f32fbeb937fee4cd7e786ea9920a967f2d83565c9f/effects)
- [Cap row original 4.98793](https://horizon-testnet.stellar.org/transactions/4336d2b04ee54632abf362e23fd0d5189adc016d86e7afdac966fbf3a96d0b22/effects)
- [First rejection operation](https://horizon-testnet.stellar.org/transactions/04c3aa63e17cb9f7734d078645bb7c869b549b9ea838a6c68b11123cc5634181/operations)
- [Second rejection operation](https://horizon-testnet.stellar.org/transactions/56195860b570921a40fae98805c1c9494162bc7f5f60b7605afb46f46c4cbc47/operations)
- [Cap row bonus 0.01207](https://horizon-testnet.stellar.org/transactions/bee3382c0bc9e3fedf1b53636a78d8f9932e481e01fc65405eddcc8c7e06a8fa/effects)

With the repository's locked dependencies installed, run from the root:

```sh
node evidence/3gry/verify-horizon-observations.cjs
node --test evidence/3gry/verify-horizon-observations.test.cjs
```

Optional **one bounded fresh historical read** (up to 32 exact GET requests, stops at first discrepancy/unavailable result, never retries):

```sh
node evidence/3gry/verify-horizon-observations.cjs --fresh rcusd
```

Observed 28 December 2026, 19:43–19:46 UTC. Sixteen retained responses were direct HTTPS; sixteen were visible as ordinary browser JSON projections after direct read timeouts. The file contains time, method, stable selected data, each projection SHA256 and source URL; raw-response digests are retained only for direct HTTPS responses. The private archival verifier, public original 30-reference projection, prior 28-of-32 signed-envelope supplemental check and this newer 30-effect observation are different scopes. No fresh signed-envelope check is asserted for RCUSD here. No setup transactions beyond the indexed funding were checked in this observation. This does not establish current state, a separate close transaction, extra assets, source-to-WASM byte identity, independent human reviewers or real-world adoption. No signatures, simulations, writes or payment occurred. Do not treat the dated read as an authorization to act.
