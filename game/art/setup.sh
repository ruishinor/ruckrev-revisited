#!/usr/bin/env bash
# Install the pinned art toolchain used by the Blender scripts in art/blender:
#   Blender 4.5.18 LTS, MPFB 2.0.18 (MakeHuman for Blender) and the CC0
#   MakeHuman asset packs. Every download is checked against a SHA-256.
#
#   RR_TOOLS=/opt bash art/setup.sh      # Blender -> $RR_TOOLS/blender, assets -> $RR_TOOLS/mh
#
# Only CC0 packs are used, so every generated model can ship in this public
# repository without attribution requirements (see art/ASSETS.md).
set -euo pipefail

TOOLS="${RR_TOOLS:-/opt}"
CACHE="${RR_CACHE:-$TOOLS/rr-downloads}"
mkdir -p "$CACHE" "$TOOLS/mh/packs"

fetch() { # url file sha256
  local url="$1" out="$CACHE/$2" sum="$3"
  if [ ! -f "$out" ] || ! echo "$sum  $out" | sha256sum -c --status -; then
    echo "downloading $2"
    curl -fsSL --retry 3 -o "$out.part" "$url"
    mv "$out.part" "$out"
  fi
  echo "$sum  $out" | sha256sum -c -
}

fetch https://download.blender.org/release/Blender4.5/blender-4.5.18-linux-x64.tar.xz \
  blender-4.5.18-linux-x64.tar.xz 1109ac2261edee8d1074283ddefc6f150a7590e1d6c73ac00144ce64cc81ffad
fetch https://extensions.blender.org/download/sha256:c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad/add-on-mpfb-v2.0.18.zip \
  mpfb-2.0.18.zip c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad
fetch https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip \
  makehuman_system_assets_cc0.zip b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107
fetch https://files.makehumancommunity.org/asset_packs/pants01/pants01_cc0.zip \
  pants01_cc0.zip e4e0ec60db34f279be291a83cfd7b342a7c5cf09bb7676682a5f39f4f6ac4ad9
fetch https://files.makehumancommunity.org/asset_packs/shirts01/shirts01_cc0.zip \
  shirts01_cc0.zip a5a723b0e84a109bb190fcfeac7f1de4138d875da3e30fe5b3340eac9f38bcd3
fetch https://files.makehumancommunity.org/asset_packs/shoes01/shoes01_cc0.zip \
  shoes01_cc0.zip ded3f70428505eabbf1f6d7b5f61196a7366ef20757103d276ad0ed336c35ada

if [ ! -x "$TOOLS/blender/blender" ]; then
  tar -xJf "$CACHE/blender-4.5.18-linux-x64.tar.xz" -C "$TOOLS"
  rm -rf "$TOOLS/blender" && mv "$TOOLS/blender-4.5.18-linux-x64" "$TOOLS/blender"
fi
BLENDER="$TOOLS/blender/blender"
"$BLENDER" --command extension install-file --repo user_default --enable "$CACHE/mpfb-2.0.18.zip" >/dev/null

rm -rf "$TOOLS/mh/system_assets" && mkdir -p "$TOOLS/mh/system_assets"
unzip -q -o "$CACHE/makehuman_system_assets_cc0.zip" -d "$TOOLS/mh/system_assets"
for p in pants01 shirts01 shoes01; do
  rm -rf "$TOOLS/mh/packs/$p" && mkdir -p "$TOOLS/mh/packs/$p"
  unzip -q -o "$CACHE/${p}_cc0.zip" -d "$TOOLS/mh/packs/$p"
done

# MPFB resolves some lookups through its user data folder.
UD="$("$BLENDER" -b --python-expr "import bpy,os;print('UD='+os.path.join(bpy.utils.user_resource('EXTENSIONS'),'.user','user_default','mpfb','data'))" 2>/dev/null | sed -n 's/^UD=//p')"
mkdir -p "$UD"
for d in clothes eyebrows eyelashes eyes hair proxymeshes skins teeth tongue; do
  ln -sfn "$TOOLS/mh/system_assets/$d" "$UD/$d"
done

echo "art toolchain ready: BLENDER=$BLENDER RR_MH=$TOOLS/mh"
