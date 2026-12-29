set -euo pipefail
cd "$(dirname "$0")"
root="$PWD/target"
mkdir -p "$root/build" "$root/v8"
codex=cc8ab2ea5654c15673ca3095fee461c88429a0c3
v8=90a65f887a0c0f048f3784afbcb320b373c8a2e0

unpack_revision() {
  local repository="$1" revision="$2" destination="$3"
  local cache="$root/$revision.git"
  if ! git -C "$cache" cat-file -e "$revision^{commit}" 2>/dev/null; then
    git init -q --bare "$cache"
    git -C "$cache" fetch --depth 1 "$repository" "$revision"
  fi
  git -C "$cache" archive "$revision" | tar -x -C "$destination"
}

unpack_revision https://github.com/openai/codex.git "$codex" "$root/build"
unpack_revision https://github.com/openai-oss-forks/rusty_v8.git "$v8" "$root/v8"

tui="$root/build/codex-rs/tui"
patch -s -d "$tui/src/dot" -p0 < upload.patch
cp reader.rs "$tui/src/t3_dot.rs"
cp main.rs "$tui/src/bin/t3-dot.rs"
printf '\nmod t3_dot;\npub use t3_dot::read_dot;\n' >> "$tui/src/lib.rs"
printf '\nimpl Subscription { pub(crate) async fn next_batch(&mut self) -> Option<Batch> { self.receiver.recv().await } }\n' >> "$tui/src/dot/live.rs"
printf '\nimpl Client { pub(crate) async fn verify_viewer(&self) -> anyhow::Result<()> { self.viewer().await.map(drop) } }\n' >> "$tui/src/dot/transport.rs"
printf '\n[[bin]]\nname = "t3-dot"\npath = "src/bin/t3-dot.rs"\n' >> "$tui/Cargo.toml"

cd "$root/build/codex-rs"
platform=$(rustc -vV | awk '/^host:/ {print $2}')
release=ptrcomp_sandbox_release_$platform
manifest=rusty_v8_$release.sha256
export RUSTY_V8_ARCHIVE="$root/librusty_v8_$release.a.gz"
export RUSTY_V8_SRC_BINDING_PATH="$root/src_binding_$release.rs"
(
  cd "$root"
  for file in "$manifest" "${RUSTY_V8_ARCHIVE##*/}" "${RUSTY_V8_SRC_BINDING_PATH##*/}"; do
    if [ ! -f "$file" ]; then
      curl -fsSL "https://github.com/openai/codex/releases/download/rusty-v8-v152.2.0/$file" -o "$file.part"
      mv "$file.part" "$file"
    fi
  done
  grep -F "  $manifest" build/third_party/v8/rusty_v8_152_2_0_release_manifests.sha256 | shasum -a 256 --check
  shasum -a 256 --check "$manifest"
)
sed -i.orig 's|^v8 = { git = .*rusty_v8.*|v8 = { path = "../../v8" }|' Cargo.toml
sed -i.orig -e 's/^version = "0.0.0"$/version = "0.180.0"/' -e '/^source = "git+.*rusty_v8.git/d' Cargo.lock
export CARGO_TARGET_DIR="$root"
if [[ "${1:-}" == --release ]]; then
  export CARGO_PROFILE_RELEASE_DEBUG=0 CARGO_PROFILE_RELEASE_STRIP=symbols
  export CARGO_PROFILE_RELEASE_LTO=off CARGO_PROFILE_RELEASE_CODEGEN_UNITS=64
  export CARGO_PROFILE_RELEASE_OPT_LEVEL=1 CARGO_PROFILE_RELEASE_INCREMENTAL=false
  cargo build --locked --release -j 6 -p codex-tui --bin t3-dot
else
  CARGO_PROFILE_DEV_DEBUG=0 cargo build --locked -j 5 -p codex-tui --bin t3-dot
fi
