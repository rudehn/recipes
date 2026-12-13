#!/usr/bin/env bash
# Renders every raster icon from public/icons/icon.svg: the home-screen PNGs
# and public/favicon.ico. Run it after changing the drawing, on a Mac with
# Google Chrome installed (Chrome draws the SVG; sips resizes; Python packs
# the .ico). The PNGs come out with no transparency, which iOS requires.
#
#   frontend/scripts/render-icons.sh
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
icons="$here/public/icons"
chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Drawn once, large, and scaled down from there: sips downsamples cleanly,
# while Chrome rendering each small size itself would snap edges to pixels.
cat >"$work/render.html" <<EOF
<body style="margin:0"><img src="file://$icons/icon.svg" width="1024" height="1024" style="display:block"></body>
EOF
"$chrome" --headless=new --disable-gpu --hide-scrollbars \
  --force-device-scale-factor=1 --window-size=1024,1024 \
  --screenshot="$work/icon-1024.png" "file://$work/render.html" 2>/dev/null

for size in 512 192 180; do
  sips -s format png -z "$size" "$size" "$work/icon-1024.png" --out "$icons/icon-$size.png" >/dev/null
done
for size in 48 32 16; do
  sips -s format png -z "$size" "$size" "$work/icon-1024.png" --out "$work/ico-$size.png" >/dev/null
done

# An .ico is a directory of images; each entry here is a whole PNG, which every
# browser that still asks for /favicon.ico understands.
python3 -I - "$work" "$here/public/favicon.ico" <<'PY'
import struct, sys
work, out = sys.argv[1], sys.argv[2]
sizes = [16, 32, 48]
images = [open(f"{work}/ico-{s}.png", "rb").read() for s in sizes]
header = struct.pack("<HHH", 0, 1, len(images))
offset = len(header) + 16 * len(images)
entries = b""
for size, data in zip(sizes, images):
    entries += struct.pack("<BBBBHHII", size, size, 0, 0, 1, 32, len(data), offset)
    offset += len(data)
with open(out, "wb") as f:
    f.write(header + entries + b"".join(images))
PY

echo "Rendered icon-512.png, icon-192.png, icon-180.png and favicon.ico"
