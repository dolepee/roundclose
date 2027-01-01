#!/bin/sh
# Normal offline Cargo release build. Receives only source, target libraries,
# an authenticated offline crate cache and a literal compiler prefix.
set -eu
umask 077
exec 3>&1
exec 1>&2
cd /inputs
sha256sum --status -c SHA256SUMS
test -z "$(find . -name '*.wasm' -print)"
printf 'Offline inputs verified. No previous WASM in input tree.\n'
tc="$(rustc --print sysroot)"
cd "$tc"
"$tc/bin/rustc" -Vv
"$tc/bin/cargo" -Vv
test "$("$tc/bin/rustc" -Vv|sed -n 's/^host: //p')" = 'x86_64-unknown-linux-gnu'
sha256sum -c /inputs/host-inputs.txt
command -v cc
test "$(uname -m)" = "x86_64"
test -d "$tc/lib/rustlib/wasm32v1-none/lib"
for i in /inputs/lib/rustlib/wasm32v1-none/lib/*;do cmp "$i" "$tc/lib/rustlib/wasm32v1-none/lib/$(basename "$i")";done
test "$1" = A || test "$1" = B
wd="/work/rebuild-$1"
mkdir -p "$wd/cargo"
cp -R /inputs/registry "$wd/cargo/"
cp -R /inputs/baseline "$wd/source"
cd "$wd/source"
export HOME="$wd" CARGO_HOME="$wd/cargo" CARGO_NET_OFFLINE=true CARGO_INCREMENTAL=0 RUSTC="$tc/bin/rustc" PATH="$tc/bin:/usr/bin:/bin"
read -r prefix < /inputs/compiler-path.txt
export RUSTFLAGS="--remap-path-prefix=$wd/source=/roundclose/source --remap-path-prefix=$CARGO_HOME=$prefix --remap-path-prefix=$tc=/roundclose/toolchain"
cargo build --offline --locked --release --target wasm32v1-none --target-dir "$wd/target" -j 3
out="$wd/target/wasm32v1-none/release/roundclose_bounded.wasm"
test -s "$out"
sha256sum "$out"
cmp Cargo.lock /inputs/baseline/Cargo.lock
cmp src/lib.rs /inputs/baseline/src/lib.rs
cmp src/math.rs /inputs/baseline/src/math.rs
cat "$out" >&3
