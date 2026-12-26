# RoundClose: one archived Stellar Testnet round

RoundClose recorded 15 fixed awards before two separate reviewer votes, then
12 redistribution credits. The archived receipts account for exactly 50 RCUSD
and zero remaining escrow. RCUSD is self-issued test-only currency, not USDC
or real money.

## Check offline

Extract the ZIP, change into that directory, and run:
```
python3 verify.py proof.json
```
No packages, account, wallet or network are needed. The verifier checks the
pinned snapshot hash, receipt inventory, ordering, allocations and integer
arithmetic. Removing or editing a receipt causes a nonzero exit. Compare the
ZIP SHA-256 against the release channel's separately stated digest. Neither a
digest inside the ZIP nor a successful run proves the network signed or
accepted the archived data.

The two reviewer aliases were assigned from distinct public signing accounts
during curation; their addresses and signed envelopes are not in this pack.
Offline checking confirms the archived mapping and totals, not reviewer
identity, control of different wallets, or chain authenticity.

## Independently check the chain, if history is available

Use Stellar Testnet's official Stellar RPC provider at
https://soroban-testnet.stellar.org and its read-only getTransaction method.
Look up the exact hashes from proof.json. Compare success and ledger, decode
the two vote source accounts to check they differ, check the named reject
calls target the same round, and inspect the transfer events for the exact
RCUSD contract. Do not sign anything. Testnet data may be reset or pruned
and the endpoint may be unreachable. A missing RPC result is inconclusive.

Schema: units are integer amounts in 10^-7 RCUSD; slots are one-based
positions, not real names or identifiers. This is one historical fixture,
not a claim about production funds or current availability.
