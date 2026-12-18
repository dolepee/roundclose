# RoundClose: one disputed award, everyone else collects

A sponsor commits fixed awards, a cap, three reviewer accounts, one disputed recipient and two ledger deadlines. Sponsor funding locks those terms. The fifteen cleared teams can collect before the review. Two of three reviewers can accept or reject only that specific grant; they cannot edit payees, protected awards, or settlement policy.

## State and custody

- **Fund**: one transfer of the exact committed pool from the sponsor. Funding requires the sponsor. Every invocation after that uses other parties or requires no contract authorization; transaction fees still require a valid source account.
- **Clear awards**: the full fixed baseline is immediately payable to each unchanged payee, independent of the dispute. There is no account or payee argument to redirect payment. Every row has its own transaction.
- **Approve**: only the disputed recipient can receive the disputed baseline, to the immutable address. The fifteen cleared awards are unaffected.
- **Reject**: the contract activates just the disputed tranche as precomputed bonuses for cleared rows, distributed proportionally to fixed awards, capped by fixed per-recipient headroom, and rounded by largest remainder with immutable row order as the tiebreak. A round whose cleared recipients cannot absorb the tranche within the cap is rejected before funding. A recipient's cleared and bonus payments are separate one-time claims.
- **Timeout**: vote remains possible through the configured decision ledger. If the dispute has no majority at the following ledger, anyone can trigger the fixed sponsor refund of just that tranche, and cleared claims remain open.
- **Close**: both payout methods are available through the configured claim ledger. After it, anyone can return only the unclaimed committed units to the immutable sponsor. Unrelated deposits are outside the contract accounting; never send one manually. A missing or disabled trustline aborts the individual transfer and leaves its claim available for retry until cutoff. If the sponsor cannot accept a refund, settlement fails closed and will retry only to the committed sponsor after it restores receipt eligibility.
- The separate `approve(Address)` and `reject(Address)` methods put the exact action in the wallet confirmation with no ambiguous boolean. Both use Soroban native `Address.require_auth`, not raw messages or SEP-53 assumptions. Each distinct immutable reviewer account can vote once. A tie or no vote cannot redirect the money. This does not establish whether a review decision was fair or whether one operator controls different keys.

## Reproduce

Rust 1.96+, pinned Cargo dependencies, wasm32v1-none, Node 24+, pinned @stellar/stellar-sdk 17.5.0.

```sh
rustup target add wasm32v1-none
cargo build --locked --release --target wasm32v1-none
rustc --test -O --edition=2021 tests/math.rs -o /tmp/roundclose-math-tests
/tmp/roundclose-math-tests
cargo test --locked --manifest-path native-harness/Cargo.toml
npm ci --ignore-scripts
```

`node --use-env-proxy testnet.cjs <new-run-name> --prove` **writes** to public Stellar testnet using new disposable Friendbot funded keys and a new test issued asset, RCUSD. This is not Circle USDC, a redeemable asset, or mainnet. It produces a public-receipt JSON in `evidence/` and keeps test keys in a separate mode-0600 `.private/` file until successful completion. Do not publish the credentials directory or pass production keys to this tool. A signed retry after an ambiguous response is intentionally not automatic.

The browser review proof uses `--prepare-wallet` for a fresh round with all fixed baseline payouts confirmed before any votes. Two ordinary testnet wallets then sign separate transactions calling the explicit `reject(Address)` method with the connected reviewer as source. Finish by passing the two reviewer hashes, reviewer order preserved, to `node --use-env-proxy testnet.cjs <run-name> --finish-wallet <reviewer-one-hash> <reviewer-two-hash>`. The runner independently verifies the two envelopes, contract, reviewer sources, method and exact decision before paying any bonuses. CLI-signed votes do not count as browser wallet verification.

## Deliberate limitations

One dispute, three configured reviewers, 2 of 3, two to sixteen recipients per round. An existing recipient shortlist and a written policy are necessary. No production code/security audit, no live organizer or real-money grant, no user adoption claim, no public hosting. Test ledger and transaction history can reset or be pruned. Contract storage has an explicit lifetime beyond the payout cutoff; applications promising indefinite availability must offer restoration. The contract's receipt/accounting model does not reverse third-party token-issuer clawbacks or regulatory restrictions on issued assets.

## Payout board preview

After running the testnet trial or copying a sanitized public-receipt JSON into `evidence/`, start `node --use-env-proxy app/server.cjs` and open `http://127.0.0.1:8721/`. By default it uses the issued proof named `issued-gate-01.json`. Set `ROUND_PROOF_FILE` to another local proof filename or `ROUND_KEY` to a different round key on that proof. This read-only route never requests wallet access, signs, or initiates a payment. It returns an explicit unavailable state rather than a fake result when main data cannot be read.

`node --test app/view.test.cjs` verifies protected rows and exact money labels, the distinction between claimable and paid redistribution, and user-facing text escaping. To cross-check any recorded run against public transaction receipts and token-transfer events, run `node --use-env-proxy verify.cjs evidence/<run>.json target/wasm32v1-none/release/roundclose_bounded.wasm`. This verifier only reads and proves actual account signatures, fixed amounts and protected recipients, no sponsor signature on round calls after funding, and exact balances by inflows minus outflows.
