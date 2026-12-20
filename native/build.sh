#!/bin/sh
# Builds the native binding for the machine this runs on, and puts it where
# src/native/binding.ts looks for it. Needs Rust 1.98 or newer.
set -e
cd "$(dirname "$0")"
cargo build --release
target_dir="${CARGO_TARGET_DIR:-target}"
name="import-integrity-native.$(node -p 'process.platform + "-" + process.arch').node"
cp "$target_dir/release/libimport_integrity_native.so" "$name"
echo "Built native/$name"
