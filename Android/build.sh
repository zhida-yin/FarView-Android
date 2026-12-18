#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"/..
tools="$PWD/.work/android"
jdk="${JAVA_HOME_OVERRIDE:-$tools/jdk}"
java="$jdk/bin/java"
javac="$jdk/bin/javac"
aapt="$tools/aapt2"
sdk="$tools/android.jar"
for file in "$java" "$javac" "$jdk/bin/keytool" "$aapt" "$sdk" "$tools/d8.jar" "$tools/apksig.jar"; do
  if [[ ! -f "$file" ]]; then
    echo "Missing $file. See Android/Tools.md." >&2
    exit 1
  fi
done
if [[ ! -s Android/assets/index.html || ! -s Android/assets/privacy-version ]]; then
  echo "Generate Android/assets/index.html before packaging the APK." >&2
  exit 1
fi

# Keep credentials out of command arguments and outside the APK and source tree.
keys="$tools/signing"
(
  umask 077
  mkdir -p "$keys"
  if [[ ! -f "$keys/farview.p12" ]]; then
    if [[ ! -s "$keys/password" ]]; then
      /usr/bin/openssl rand -hex 32 > "$keys/password"
    fi
    "$jdk/bin/keytool" -genkeypair -alias farview -keyalg RSA -keysize 3072 -validity 10000 \
      -keystore "$keys/farview.p12" -storetype PKCS12 -storepass:file "$keys/password" \
      -dname "CN=FarView Local Test" -noprompt
  fi
)
build="$(mktemp -d "$tools/build.XXXXXXXX")"
trap 'rm -rf -- "$build"' EXIT
mkdir -p "$build"/{generated,classes,tool,dex} dist

"$aapt" compile --dir Android/res -o "$build/resources.zip"
"$aapt" link -I "$sdk" -A Android/assets --manifest Android/AndroidManifest.xml \
  --min-sdk-version 28 --target-sdk-version 36 --java "$build/generated" \
  -o "$build/unsigned.apk" "$build/resources.zip"

sources=()
while IFS= read -r -d '' src; do sources+=("$src"); done < <(find Android/src "$build/generated" -type f -name '*.java' -print0)
"$javac" --release 8 -Xlint:-options -encoding UTF-8 -cp "$sdk" -d "$build/classes" "${sources[@]}"
"$javac" --release 8 -Xlint:-options -encoding UTF-8 -cp "$build/classes:$sdk" -d "$build/tool" Android/test/ShotZoomTest.java Android/test/ShotOrientationTest.java Android/test/PrivacyTest.java
"$java" -ea -cp "$build/classes:$build/tool" cn.farview.discover.ShotZoomTest
"$java" -ea -cp "$build/classes:$build/tool" cn.farview.discover.ShotOrientationTest
"$java" -ea -cp "$build/classes:$build/tool:$sdk" cn.farview.discover.PrivacyTest
(cd "$build/classes" && /usr/bin/zip -q -X -r "$build/app.jar" .)
"$java" -cp "$tools/d8.jar" com.android.tools.r8.D8 --release --min-api 28 \
  --lib "$sdk" --output "$build/dex" "$build/app.jar"
/usr/bin/zip -q -j "$build/unsigned.apk" "$build"/dex/*.dex

"$javac" -encoding UTF-8 -cp "$tools/apksig.jar" -d "$build/tool" Android/BuildSigner.java
"$java" -cp "$tools/apksig.jar:$build/tool" BuildSigner "$keys" "$build/unsigned.apk" "$build/FarView.apk"
/usr/bin/unzip -tq "$build/FarView.apk"
"$aapt" dump badging "$build/FarView.apk" | tee "$build/badging"
for line in "package: name='cn.farview.discover'" "minSdkVersion:'28'" "targetSdkVersion:'36'" \
    "launchable-activity: name='cn.farview.discover.MainActivity'"; do
  grep -Fq "$line" "$build/badging" || { echo "Bad APK metadata: $line" >&2; exit 1; }
done
# Google Play requires a signed app bundle. Keep direct APK builds available
# without bundletool for developers doing local camera tests.
if [[ "${1:-}" == --bundle ]]; then
  bundletool="$tools/bundletool.jar"
  if [[ ! -s "$bundletool" ]]; then
    echo "Run Android/fetch-tools.sh to install bundletool." >&2
    exit 1
  fi
  "$aapt" convert --output-format proto -o "$build/module.apk" "$build/unsigned.apk"
  mkdir -p "$build/base"/{manifest,dex}
  /usr/bin/unzip -q "$build/module.apk" 'res/*' 'resources.pb' 'assets/*' AndroidManifest.xml -d "$build/base"
  mv "$build/base/AndroidManifest.xml" "$build/base/manifest/"
  cp "$build"/dex/*.dex "$build/base/dex/"
  (cd "$build/base" && /usr/bin/zip -q -X -r "$build/base.zip" .)
  "$java" -jar "$bundletool" build-bundle --modules="$build/base.zip" --output="$build/FarView.aab"
  jarsigner="${JARSIGNER_OVERRIDE:-$jdk/bin/jarsigner}"
  if [[ ! -x "$jarsigner" && -z "${JARSIGNER_OVERRIDE:-}" ]]; then
    jarsigner="$tools/temurin21/Contents/Home/bin/jarsigner"
  fi
  if [[ ! -x "$jarsigner" ]]; then echo "Set JARSIGNER_OVERRIDE or use a full JDK" >&2; exit 1; fi
  "$jarsigner" -keystore "$keys/farview.p12" -storetype PKCS12 \
    -storepass:file "$keys/password" -digestalg SHA-256 -sigalg SHA256withRSA "$build/FarView.aab" farview
  "$jarsigner" -verify -strict -keystore "$keys/farview.p12" -storetype PKCS12 \
    -storepass:file "$keys/password" "$build/FarView.aab" farview
  "$java" -jar "$bundletool" validate --bundle="$build/FarView.aab"
  "$java" -jar "$bundletool" dump manifest --bundle="$build/FarView.aab" --module=base > "$build/bundle-manifest.xml"
  grep -Fq 'package="cn.farview.discover"' "$build/bundle-manifest.xml"
  grep -Fq 'android:targetSdkVersion="36"' "$build/bundle-manifest.xml"
  mv "$build/FarView.aab" dist/FarView.aab
  shasum -a 256 dist/FarView.aab
fi
mv "$build/FarView.apk" dist/FarView.apk
shasum -a 256 dist/FarView.apk
