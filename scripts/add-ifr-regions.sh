#!/bin/bash
# Adds the FAA IFR Low / IFR High enroute charts to the app's region downloads, without
# rebuilding the basemaps and sectionals already on R2.
#
# Reads the published regions.json, cuts both IFR charts for every lower-48 region (only the
# needed parts of the big R2 files are downloaded), and writes an updated regions.json that lists
# them as optional add-ons ("optional": true) next to each region's existing files. The catalog
# version is kept, so regions already saved on phones are not marked outdated.
#
# Needs:  brew install pmtiles          (and for the upload: brew install rclone)
#
# Usage:  bash scripts/add-ifr-regions.sh                  # build only, into ./map-regions-ifr
#         UPLOAD=yes bash scripts/add-ifr-regions.sh       # build (or reuse) and upload to R2
#
# The upload asks for your R2 Account ID and an R2 API token's Access Key ID and Secret (as
# make-map-regions.sh). They are only kept in memory for this run, never written to a file.
set -euo pipefail

TILES="https://tiles.flightelevate.com/tiles"
IFR_LOW="${IFR_LOW:-$TILES/ifr-low-2026-10-29.pmtiles}"     # keep in sync with src/config.ts
IFR_HIGH="${IFR_HIGH:-$TILES/ifr-high-2026-10-29.pmtiles}"
PUBLIC_BASE="$TILES/regions"
OUT="${OUT:-map-regions-ifr}"
# Where the IFR charts have tiles (lower 48): regions outside it get no IFR add-ons.
IFR_BOUNDS="-131.2,23.1,-62.6,50.1"

command -v pmtiles >/dev/null || { echo "Install the pmtiles tool first:  brew install pmtiles"; exit 1; }
mkdir -p "$OUT"
size() { stat -f%z "$1"; }

echo "Reading the published regions.json…"
curl -sf "$PUBLIC_BASE/regions.json" -o "$OUT/regions-published.json" || { echo "Could not download $PUBLIC_BASE/regions.json"; exit 1; }

# Regions that get IFR: sectional regions overlapping the lower-48 IFR coverage. id|bbox
REGIONS=()
while IFS= read -r line; do REGIONS+=("$line"); done < <(python3 -c '
import json, sys
iw, is_, ie, in_ = (float(x) for x in sys.argv[2].split(","))
for r in json.load(open(sys.argv[1]))["regions"]:
    if not any(f.get("kind") == "sectional" for f in r["files"]): continue
    w, s, e, n = r["bbox"]
    if w < ie and e > iw and s < in_ and n > is_:
        print(r["id"] + "|" + ",".join(str(x) for x in r["bbox"]) + "|" + r["name"])
' "$OUT/regions-published.json" "$IFR_BOUNDS")
echo "${#REGIONS[@]} regions get IFR charts"

FAILED=0
extract() {
  local source="$1" file="$2" try
  shift 2
  [ -f "$file" ] && return 0
  for try in 1 2 3 4 5; do
    rm -f "$file.part"
    if pmtiles extract "$source" "$file.part" "$@"; then
      mv "$file.part" "$file"
      return 0
    fi
    echo "    ! download failed (try $try of 5), retrying in $((try * 10)) s…"
    sleep $((try * 10))
  done
  echo "    ✗ giving up on $(basename "$file") for now; run the script again later to finish it."
  rm -f "$file.part"
  FAILED=$((FAILED + 1))
  return 0
}

for entry in "${REGIONS[@]}"; do
  IFS='|' read -r id bbox name <<<"$entry"
  echo "==> $name"
  extract "$IFR_LOW" "$OUT/$id-$(basename "$IFR_LOW")" --bbox="$bbox"
  extract "$IFR_HIGH" "$OUT/$id-$(basename "$IFR_HIGH")" --bbox="$bbox"
done

# The published catalog plus the IFR files that are built (a region without them is left as is).
python3 - "$OUT" "$PUBLIC_BASE" "$(basename "$IFR_LOW" .pmtiles)" "$(basename "$IFR_HIGH" .pmtiles)" <<'PY'
import json, os, sys
out, base, low, high = sys.argv[1:5]
cat = json.load(open(os.path.join(out, "regions-published.json")))
added = 0
for r in cat["regions"]:
    r["files"] = [f for f in r["files"] if f.get("kind") not in ("ifr-low", "ifr-high")]
    for kind, ed in (("ifr-low", low), ("ifr-high", high)):
        name = f'{r["id"]}-{ed}.pmtiles'
        path = os.path.join(out, name)
        if os.path.exists(path):
            r["files"].append({"kind": kind, "optional": True, "url": f"{base}/{name}", "bytes": os.path.getsize(path)})
            added += 1
json.dump(cat, open(os.path.join(out, "regions.json"), "w"), indent=1)
print(f"regions.json: {added} IFR files listed, version kept ({cat.get('version')})")
PY

echo
echo "Built in $OUT: $(ls "$OUT"/*.pmtiles 2>/dev/null | wc -l | tr -d ' ') IFR files, $(du -sh "$OUT" | cut -f1)"
if [ "$FAILED" -gt 0 ]; then
  echo "! $FAILED file(s) could not be downloaded. Run the script again to finish them (finished files are reused)."
  [ "${UPLOAD:-}" = "yes" ] && { echo "Not uploading until everything is built."; exit 1; }
fi

if [ "${UPLOAD:-}" = "yes" ]; then
  command -v rclone >/dev/null || { echo "Install rclone to upload:  brew install rclone"; exit 1; }
  BUCKET="${R2_BUCKET:-flightelevate-map}"
  echo
  read -r -p "R2 Account ID: " ACCOUNT_ID
  read -r -p "R2 Access Key ID: " ACCESS_KEY
  read -r -s -p "R2 Secret Access Key (hidden): " SECRET_KEY
  echo
  # Trim stray spaces from copying, then check each value looks right (without showing it).
  ACCOUNT_ID="$(printf '%s' "$ACCOUNT_ID" | tr -d '[:space:]')"
  ACCESS_KEY="$(printf '%s' "$ACCESS_KEY" | tr -d '[:space:]')"
  SECRET_KEY="$(printf '%s' "$SECRET_KEY" | tr -d '[:space:]')"
  check() { # name value expected-length
    if [[ "$2" =~ ^[0-9a-f]+$ ]] && [ "${#2}" -eq "$3" ]; then echo "    ok  $1"
    else echo "    ✗  $1: got ${#2} characters$([[ "$2" =~ ^[0-9a-f]*$ ]] || echo ', not only 0-9/a-f'), expected $3 (0-9, a-f)"; BADKEY=1; fi
  }
  BADKEY=0
  check "Account ID" "$ACCOUNT_ID" 32
  check "Access Key ID" "$ACCESS_KEY" 32
  check "Secret Access Key" "$SECRET_KEY" 64
  if [ "$BADKEY" -ne 0 ]; then
    echo "These don't look like R2 S3 credentials. In Cloudflare: R2 Object Storage → Manage API tokens →"
    echo "create a token (Object Read & Write, bucket $BUCKET) and use its 'Access Key ID' and"
    echo "'Secret Access Key' (not the 'Token value'). The Account ID is on the R2 overview page."
    exit 1
  fi
  # rclone reads its settings from these variables, so nothing is saved to a config file.
  export RCLONE_CONFIG_FER2_TYPE=s3 RCLONE_CONFIG_FER2_PROVIDER=Cloudflare RCLONE_CONFIG_FER2_ACL=private
  export RCLONE_CONFIG_FER2_ENDPOINT="https://$ACCOUNT_ID.r2.cloudflarestorage.com"
  export RCLONE_CONFIG_FER2_ACCESS_KEY_ID="$ACCESS_KEY" RCLONE_CONFIG_FER2_SECRET_ACCESS_KEY="$SECRET_KEY"
  echo "==> Uploading to $BUCKET/tiles/regions"
  # rclone is pointed at the bucket itself (a sub-folder as destination trips its "is a file"
  # check on R2); a temporary folder tiles/regions -> $OUT gives the files their path.
  STAGE="$(mktemp -d)"
  mkdir -p "$STAGE/tiles"
  ln -s "$(cd "$OUT" && pwd)" "$STAGE/tiles/regions"
  common=(--copy-links --s3-no-check-bucket --s3-upload-cutoff 100M --s3-chunk-size 64M)
  # Region files first, the list last, so the app never lists a file that is not there yet.
  rclone copy "$STAGE" "fer2:$BUCKET" "${common[@]}" --progress \
    --include "/tiles/regions/*.pmtiles"
  rclone copy "$STAGE" "fer2:$BUCKET" "${common[@]}" \
    --include "/tiles/regions/regions.json" --header-upload "Cache-Control: no-cache"
  rm -rf "$STAGE"
  unset RCLONE_CONFIG_FER2_ACCESS_KEY_ID RCLONE_CONFIG_FER2_SECRET_ACCESS_KEY SECRET_KEY ACCESS_KEY
  echo "✔ Uploaded. The app offers IFR Low / IFR High under each lower-48 region in Downloads."
  echo "  Check: curl -s $PUBLIC_BASE/regions.json | head -c 300"
else
  echo
  echo "Not uploaded. To upload:  UPLOAD=yes OUT=\"$OUT\" bash scripts/add-ifr-regions.sh"
fi
