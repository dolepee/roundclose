# Contract reproduction and WASM checksum

The native Soroban contract and harness are preserved under baseline. Soroban SDK is exactly 25.1.0; Cargo.lock and native-harness/Cargo.lock, Rust sources and test inputs are pinned in CONTRACT-BUILD-PINS.json.

The previously observed deployed WASM code hash for the native-XLM ordinary round is:

    23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2

It is the SHA256 of the deployed WASM byte sequence, independently checked against the recorded constructor and contract storage in the historical Testnet funding evidence. Contract CAHY6X2GIWMQW5MCMFLRZJWR2S2DOX4HNDTN5KWJ5CHSBHEBLPS46SHT. This file is not proof that the current source has freshly rebuilt into that precise byte sequence. The original export did not identify the exact compiler patch. A later independent review of the retained SBR7Q deployed WASM code at ledger 6450534 identified its embedded compiler metadata as `1.96.0` and SDK metadata as `25.1.0#86c50a1ea4f87b40add3064ff9df95c7553565c5`. This identifies the reported compiler and SDK versions, not the complete historical build environment.

## Matching Linux rebuild on 1 January 2027

Four clean Linux x86-64 builds from the pinned source matched every byte of the retained 26,671-byte Testnet module. The first two used separate build directories. The other two checked the offline package and the smaller [reproduction instructions](tools/reproduce-observed/README.md). All four ran locally under one operator.

The comparison decoded the saved Testnet contract code entry at ledger 6,371,864, checked its key and code hash, and compared its bytes with the fresh outputs. The method uses a pinned Rust 1.96.0 compiler, the `wasm32v1-none` target, Soroban SDK 25.1.0 and the locked crate archives. The observed code supplies a 65-byte Cargo path prefix for Rust path remapping. The reference file stays outside the offline compiler container. The build uses four files from the checked contract project and compares the compiler's unedited output to the reference.

The rebuilt module passed all five unchanged local Soroban host tests. The four Rust payout math tests also passed. This establishes a matching recipe under these conditions. It does not authenticate the historical builder or prove that the recorded ledger included a particular entry. There is no independent build attestation. The earlier differing results and the export-time flags are preserved below.

## 1. Verify source and lockfile integrity

From the root of the extracted source archive, verify the source manifest (GNU sha256sum):

    sha256sum -c SOURCE-SHA256SUMS.txt

Or on macOS using its normal shasum:

    shasum -a 256 -c SOURCE-SHA256SUMS.txt

Then run the Node-only check (already available from the judge quickstart):

    npm run verify:contract-source

This verifies the exact contract sources, manifests, locks, native harness sources, pinned hash constant and recorded public storage. It outputs JSON with sourceInputsVerified true and sourceToDeployedWasmByteMatchVerified false. No Rust tooling, chain calls, keys, transaction or installation is required for this check.

## 2. Build and test in a supported Rust environment

The documented source requirement is Rust 1.96 or newer. Rust 1.96.0 is a precise starting point for reproduction, consistent with the retained deployed binary metadata. Matching the reported compiler version alone does not establish a byte-identical build. Use a compatible normally installed and authorized toolchain. If Rust 1.96.0 and wasm32v1-none are missing, obtain the toolchain/target through the ordinary trusted Rust installation process in an authorized environment first.

Record exact compiler/host details and target:

    rustc +1.96.0 -Vv
    cargo +1.96.0 -V
    rustup target list --installed --toolchain 1.96.0

The listed targets must include wasm32v1-none. From the source root:

    cd baseline
    cargo +1.96.0 build --locked --release --target wasm32v1-none --target-dir target
    cargo +1.96.0 test --locked --manifest-path native-harness/Cargo.toml

The release profile (size optimization, overflow checks, panic abort, single codegen unit, LTO, symbol stripping) is part of the pinned Cargo.toml. Do not change dependencies, profile, target, source or compiler flags and call it a byte-identical rebuild. If dependency downloads are unavailable, use the normal trusted package cache, retain the locks and rerun with --offline in a prepared environment; do not silently switch versions.

The harness imports the freshly built target/wasm32v1-none/release/roundclose_bounded.wasm and exercises the contract on an isolated local Soroban ledger. The pure math regression suite can also run locally:

    rustc +1.96.0 --test -O --edition=2021 tests/math.rs -o target/roundclose-math-tests
    target/roundclose-math-tests

Return to the source root, then compare the locally built WASM against the observed Testnet code hash:

    cd ..
    npm run verify:contract-wasm

The checker accepts only baseline/target/wasm32v1-none/release/roundclose_bounded.wasm, a regular non-symlink WASM file with the correct magic/version and exact SHA256. If the artifact is absent, invalid or mismatched, the command exits nonzero and reports no match. If the hash matches, it records localWasmMatchesObservedCodeHash true for the local artifact only. It retains sourceToDeployedWasmByteMatchVerified false and sourceBuildProvenanceIndependentlyChecked false because the checker cannot establish whether the artifact was freshly built from these sources or copied. Report the independently witnessed compiler/target build, matching hash and actual native test results together to establish reproduction. This local check never deploys, funds, signs or transmits a transaction.

A compiler/version mismatch can yield different WASM bytes even when local behavior passes. Preserve the differing hash and report "fresh build behavior passed, deployed byte match not reproduced" until a matching build is actually demonstrated. Do not advertise a different byte hash as the existing contract code.

## 3. Evidence boundary

The earlier genuine Testnet operator outcome was 0.6 test XLM clear payout while a held award remained unresolved, 0.3 refund to the immutable sponsor after cutoff, zero committed residual. A separate earlier ordinary round was genuinely deployed and funded with 0.9 test XLM; its held-award receipt was not verified. The later SBR7Q round on 25–26 December 2026 completed the approved lifecycle: 0.6 clear paid, 0.2 held paid, 0.1 returned to the immutable sponsor. These recorded histories are distinct; the later actual held-award receipt does not establish fresh source-to-deployed WASM reproduction.

## 4. Independent reproduction attempts, 26 December 2026

Using the exact pinned source, lockfiles and verified dependency archives, an independent reviewer completed fresh offline locked release builds for the wasm32v1-none target. The recorded SBR7Q code was retained from the genuine Testnet witness; no contract was redeployed.

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| Recorded deployed WASM (metadata Rust 1.96.0; SDK 25.1.0) | 26,671 | `23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2` |
| Fresh Rust 1.96.1 locked build | 26,656 | `7946dac0bb79b8c5796bdd1eeb41370b2352dadeb998f979b3cbeea94e7360dd` |
| Fresh Rust 1.96.0 locked build | 26,655 | `b94270edef5bc4154dd18a5310b4ebca5ad1267046bdaa91ee06668fc1115aa7` |
| Fresh Rust 1.96.0 locked build, bounded path remapping retry | 26,671 | `9821f0ccbc2dfe13c0901a842a171d7d9d52c5469414487fbd5c12e7f75c67a6` |

The Rust 1.96.1 freshly built artifact passed all five native Soroban harness tests; the pure Rust math suite passed all four tests. These are local behavior tests, not tests of byte identity. The separate Rust 1.96.0 compiler retry built successfully and passed the same five unchanged native Soroban harness tests but still did not match the recorded deployed code. The retained exact deployed WASM was independently extracted from the recorded public code XDR, with its SHA256 checked before and after testing, then registered directly in an isolated local Soroban ledger under the Rust 1.96.0 harness. It passed the same five unchanged native WASM tests, including clear payment before votes, immutable destination, missing-destination rollback, rejection redistribution, and timeout/exact close. These are offline tests of the actual deployed byte sequence, not new Testnet transactions. The actual retained deployed code is the source of the published code hash; neither fresh output is represented as deployed code.

The cause of the complete mismatch remains unverified. Embedded Cargo cache paths differ between the recorded and fresh builds, showing environment-dependent bytes. One bounded Rust 1.96.0 path-remapped retry with all 216 dependency archives independently pinned matched the historical embedded prefixes, the 26,671-byte length and 10 of 13 WASM sections (including the global section). The function, code and data sections still differed, with 1,951 differing byte positions. It did not reproduce the deployed SHA256; the mismatch is not merely metadata or a path change. No further build or test of the remapped artifact was performed. Matching compiler and SDK metadata does not prove matching build inputs or environment. No source-to-deployed byte identity or general behavioral equivalence has been established; the three tested artifacts passed the same five bounded harness cases. The seven genuine recorded Testnet receipts and their verified accounting are unaffected. The earlier machine-readable export pins and verification flags describe the earlier export, not these subsequent observed attempts. Do not infer production audit, user adoption, reviewer fairness or complete live wallet lifecycle.
