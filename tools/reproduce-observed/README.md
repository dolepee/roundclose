# Rebuild the observed RoundClose contract

This is a small reviewer method for comparing a checked-out RoundClose source tree to an observed WASM binary. The compilation runs offline. The script makes no RPC calls, uses no wallet and never sends a transaction.

## Inputs

- Python 3.11 or later and a local Docker engine with Linux x86-64 support.
- A clean RoundClose checkout matching the eleven [published input hashes](https://github.com/dolepee/roundclose/blob/6303c9fa6e56f115a80e9f1d9ba14867d20e4ed5/CONTRACT-BUILD-PINS.json).
- An independently retained copy of the public contract WASM or the plain JSON response for its single Stellar `getLedgerEntries` contract-code key. Expected hash `23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2`. The four-byte entry type is 7, followed by the 32 hash bytes. A transaction hash or a human-readable state report alone is insufficient.
- The six files in the Rust 1.96.0 `wasm32v1-none` target library, a Cargo sparse-index cache with the 202 archives listed in the contract's Cargo.lock, and the pinned Rust Docker image.

The original code includes a compiler source path. The checker obtains the 65-byte Cargo prefix only from a hash-matched reference, verifies the prefix digest and uses it in Rust's path mapping. The reference binary and RPC response stay outside the compiler container. No old output is edited to produce a match.

## Provisioning

If your environment already has the inputs, skip this part. These one-time dependency commands require a registry connection. Run them from the checkout root with a clean Cargo home that uses the standard public sparse index.

```sh
rustup toolchain install 1.96.0 --profile minimal --target wasm32v1-none
cargo +1.96.0 fetch --locked --manifest-path baseline/Cargo.toml
docker pull --platform linux/amd64 rust@sha256:4732ca96fd086cb9be682050c3f0176288eebaac2b80aa2bcefccfaf198e1950
```

## Compare

From the checkout root, set the first two paths for your local files. Use a new output directory outside the checkout. On a Mac using Docker Desktop, append `--context desktop-linux` when needed. Use `--cargo-home` if the registry isn't at the default location.

```sh
CHECKER=tools/reproduce-observed/rebuild.py
OBSERVED=/path/to/retained-contract.wasm
TARGET_LIB="$(rustc +1.96.0 --print target-libdir --target wasm32v1-none)"
python3 "$CHECKER" --source . --reference "$OBSERVED" --target-lib "$TARGET_LIB" --output ../roundclose-verification
```

Omit `--output` for the input check only. The optional `--scratch` path must be readable by the local Docker engine. The script stages four source files, only the locked archives and their index entries, the verified compiler inputs, and the build command in a new temporary directory. No `.cargo` credentials, user configuration, previous build outputs, project evidence files or reusable signed data enter the compiler. The Linux container has networking disabled. It runs a locked release build targeting `wasm32v1-none`. The exported bytes must be identical to the supplied reference. The script writes the compiler log, the new WASM and a JSON summary. A failure leaves no verified result.

A match demonstrates an available source-to-binary recipe under these conditions. It does not authenticate the historical compiler operator, independently verify the origin of the supplied observation, prove ledger inclusion or certify every behavior. Prior fresh Mac builds differed even after matching the byte count. Their conclusions remain accurate for those builds.
