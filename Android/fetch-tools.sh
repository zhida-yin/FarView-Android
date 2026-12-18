#!/bin/bash
# Download pinned Android build tools for macOS. No changes to the system SDK or JDK.
set -euo pipefail
cd "$(dirname "$0")"/..
mkdir -p .work/android
cd .work/android
maven='https://dl.google.com/dl/android/maven2/com/android/tools'
sdk='https://dl.google.com/android/repository/platform-36_r02.zip'
bundletool='https://github.com/google/bundletool/releases/download/1.18.3/bundletool-all-1.18.3.jar'
stage="$(mktemp -d "$PWD/download.XXXXXXXX")"
trap 'rm -rf -- "$stage"' EXIT

checksum_ok() {
  [[ -f "$1" ]] && [[ "$(shasum -a 256 "$1" | cut -d' ' -f1)" = "$2" ]]
}

fetch_verified() {
  local name="$1" expected="$2" url="$3"
  if checksum_ok "$name" "$expected"; then return; fi
  curl --fail --show-error --silent --location --retry 2 --max-time 480 \
       --proto '=https' --proto-redir '=https' --output "$stage/$name" "$url"
  if ! checksum_ok "$stage/$name" "$expected"; then
    echo "Checksum mismatch for $name" >&2
    exit 1
  fi
  mv "$stage/$name" "$name"
}

fetch_verified aapt.jar 8cfca8d3fcb8ad45cf46e3780cdd4a64cb38c70ca45b442655de9f3e7d19efc1 \
    "$maven/build/aapt2/8.7.3-12006047/aapt2-8.7.3-12006047-osx.jar"
fetch_verified d8.jar 58366f77067207c39a17d469de7b05701d2877212a9c55201bcb0af43e59e903 \
    "$maven/r8/8.7.18/r8-8.7.18.jar"
fetch_verified apksig.jar c070ed1394629d74641aa0906f60b2ffa1ee77e6366a1f93437f59717b1aeb89 \
    "$maven/build/apksig/8.7.3/apksig-8.7.3.jar"
fetch_verified bundletool.jar a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29 "$bundletool"

# Android SDK Platform 36 revision 2. Check both the official SDK archive
# and the extracted platform jar before replacing the local compile SDK.
platform_hash=d9eb9da824d9e247a352f570f01e1169e725b2954bca9e283a71786c59b59f9a
if ! checksum_ok android.jar "$platform_hash"; then
  fetch_verified platform-36_r02.zip 37607369a28c5b640b3a7998868d45898ebcb777565a0e85f9acf36f29631d2e "$sdk"
  /usr/bin/unzip -p platform-36_r02.zip android-36/android.jar > "$stage/android.jar"
  if ! checksum_ok "$stage/android.jar" "$platform_hash"; then
    echo "Checksum mismatch for android.jar" >&2
    exit 1
  fi
  mv "$stage/android.jar" android.jar
fi
/usr/bin/unzip -p aapt.jar aapt2 > "$stage/aapt2"
chmod +x "$stage/aapt2"
mv "$stage/aapt2" aapt2
./aapt2 version

# Some JetBrains runtimes include javac but omit both jarsigner and
# jdk.jartool. Keep the complete signing JDK separate from the build JDK.
jdk="${JAVA_HOME_OVERRIDE:-$PWD/jdk}"
if [[ "$(uname -m)" = arm64 && ! -x "${JARSIGNER_OVERRIDE:-$jdk/bin/jarsigner}" && ! -e temurin21 ]]; then
  # Eclipse Adoptium, OpenJDK 21.0.13.1+2, macOS AArch64.
  fetch_verified temurin21-signing.tar.gz 48067f2b7c958ed104a9d8a5749be7d25220b0a356b4d2d1bcfaab3e16ad0b14 \
    "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_aarch64_mac_hotspot_21.0.13.1_2.tar.gz"
  mkdir "$stage/temurin21"
  /usr/bin/tar -xzf temurin21-signing.tar.gz -C "$stage/temurin21" --strip-components 1
  test -x "$stage/temurin21/Contents/Home/bin/jarsigner"
  mv "$stage/temurin21" temurin21
fi
