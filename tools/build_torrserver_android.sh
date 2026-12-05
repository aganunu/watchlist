#!/usr/bin/env bash
# Build the pinned upstream executable for Android acceptance. Outputs stay outside the APK.
set -euo pipefail

source_commit=cfefc6c99699471d96d781fe3a3e30f300fc56a5
go_version=go1.25.7
ndk_revision=27.0.12077973

if [[ $# != 3 ]]; then
    echo "Usage: GO_BIN=/path/to/go bash $0 TORRSERVER_CHECKOUT ANDROID_NDK NEW_OUTPUT_DIR" >&2
    exit 2
fi

checkout=$(realpath "$1")
ndk=$(realpath "$2")
output=$(realpath -m "$3")
go_bin=$(realpath "$(command -v "${GO_BIN:-go}")")
toolchain="$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin"

if [[ $(git -C "$checkout" rev-parse HEAD) != "$source_commit" ]]; then
    echo "Expected TorrServer MatriX.152 at $source_commit." >&2
    exit 1
fi
if [[ $(GOTOOLCHAIN=local "$go_bin" env GOVERSION) != "$go_version" ]]; then
    echo "Expected $go_version." >&2
    exit 1
fi
if [[ $(awk -F= '/^Pkg[.]Revision[[:space:]]*=/{gsub(/[[:space:]]/,"",$2);print $2}' "$ndk/source.properties") != "$ndk_revision" ]]; then
    echo "Expected Android NDK $ndk_revision." >&2
    exit 1
fi
if [[ -e "$output" ]]; then
    echo "Choose a new output directory." >&2
    exit 1
fi

scratch=$(mktemp -d)
# Stage on the destination filesystem so only a complete result appears at the final path.
mkdir -p "$(dirname "$output")"
staging=$(mktemp -d "$(dirname "$output")/.torrserver-build.XXXXXXXX")
trap 'rm -rf -- "$scratch" "$staging"' EXIT
git -C "$checkout" archive --format=tar --prefix=TorrServer-MatriX.152/ "$source_commit" |
    gzip -n > "$staging/TorrServer-MatriX.152-source.tar.gz"
tar -xzf "$staging/TorrServer-MatriX.152-source.tar.gz" -C "$scratch"
src="$scratch/TorrServer-MatriX.152"
cp "$src/LICENSE" "$staging/LICENSE"
cd "$src/server"

build() {
    local abi=$1 architecture=$2 arm=$3 compiler=$4
    env GOENV=off GOWORK=off GOTOOLCHAIN=local GOFLAGS= CGO_ENABLED=1 GOOS=android \
        GOARCH="$architecture" GOARM="$arm" CC="$toolchain/$compiler" \
        "$go_bin" build -mod=readonly -trimpath -buildvcs=false -tags=nosqlite \
        -ldflags '-s -w -checklinkname=0 -X server/version.Version=MatriX.152' \
        -o "$staging/TorrServer-$abi" ./cmd
}

build armeabi-v7a arm 7 armv7a-linux-androideabi21-clang
build arm64-v8a arm64 '' aarch64-linux-android21-clang

cd "$staging"
sha256sum TorrServer-armeabi-v7a TorrServer-arm64-v8a TorrServer-MatriX.152-source.tar.gz LICENSE > SHA256SUMS
printf 'TorrServer %s\nGo %s\nAndroid NDK %s\n' "$source_commit" "$go_version" "$ndk_revision" > BUILD-INFO
mv -T -- "$staging" "$output"
printf 'Built Android acceptance artifacts in %s\n' "$output"
