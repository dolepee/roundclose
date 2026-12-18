# Local grant operator worksheet

From a pinned install: `node app/server.cjs`, then choose **Organizer worksheet** from `http://127.0.0.1:8721/`. For the worksheet alone, `node app/operator-server.cjs` still serves `http://127.0.0.1:4315/organizer`.
Run `node --test app/operator.test.cjs` for the model and local HTTP entry checks.

Import two to sixteen grants, configure three distinct reviewer accounts and cutoffs,
and assign one row to hold. Review the base allocation, which amount would wait for
a decision, and the fixed capped redistribution preview. The example uses fictional
addresses, not spendable or payable accounts. The worksheet never labels imported
data as paid or signs, stores, submits, or broadcasts anything.

The validation deliberately targets standard Stellar G accounts and a stated
seven-decimal test token contract. It does not inspect trustlines, token decimals,
account ownership, network TTL, or balances. The planning ledger comes from the
form, not from a network. The contract and a separate Testnet check remain
authoritative before any live policy creation, funding, or payment claim.
