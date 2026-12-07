#!/bin/bash
# Builds the region map downloads for the app's "Offline maps" list (Layers panel).
#
# For every region in REGIONS below:
#   Standard  basemap cut from the world file (zoom 0-MAXZOOM, 12 today) and, for US regions,
#             the FAA sectional. Only the needed parts of the big R2 files are downloaded.
#   IFR       (optional add-ons, US lower 48) the FAA IFR Low and IFR High enroute charts cut to
#             the region; the app offers them next to the region download. SKIP_IFR=yes skips them.
#   Detailed  (optional) a high-zoom basemap built for that region on its own, published at
#             tiles/detail/<id>.pmtiles. The script finds it and offers it in the app; it is not
#             copied. A full-detail world (~120 GB) is never needed: add detailed files region
#             by region (country, or state for big countries) whenever they exist.
# Then writes regions.json and (with UPLOAD=yes) uploads to R2 under tiles/regions/.
# Run it again after publishing new world/sectional files or new detailed regions.
#
# Needs:  brew install pmtiles          (and for the upload: brew install rclone)
#
# Usage:  bash scripts/make-map-regions.sh                  # build only, into ./map-regions
#         UPLOAD=yes bash scripts/make-map-regions.sh       # build (or reuse) and upload to R2
#         MAXZOOM=11 bash scripts/make-map-regions.sh       # smaller standard downloads
#         SKIP_DETAIL=yes bash scripts/make-map-regions.sh  # skip looking for detailed files
#
# The upload asks for your R2 Account ID and an R2 API token's Access Key ID and Secret (the same
# kind of keys as FlightElevate-FrontEnd/docs/map/R2-UPLOAD-STEPS.md). They are only kept in
# memory for this run, never written to a file.
set -euo pipefail

TILES="https://tiles.flightelevate.com/tiles"
WORLD="${WORLD:-$TILES/world-2026-11-26.pmtiles}"        # keep in sync with src/config.ts
SECTIONAL="${SECTIONAL:-$TILES/sectional-2026-10-29.pmtiles}"
IFR_LOW="${IFR_LOW:-$TILES/ifr-low-2026-10-29.pmtiles}"      # keep in sync with src/config.ts
IFR_HIGH="${IFR_HIGH:-$TILES/ifr-high-2026-10-29.pmtiles}"
# Where the IFR charts have tiles (lower 48): regions outside it get no IFR add-ons.
IFR_BOUNDS="-131.2,23.1,-62.6,50.1"
DETAIL_BASE="${DETAIL_BASE:-$TILES/detail}"             # detailed files: $DETAIL_BASE/<id>.pmtiles
MAXZOOM="${MAXZOOM:-12}"   # standard detail: 12 shows towns and roads, plenty for VFR
OUT="${OUT:-map-regions}"
PUBLIC_BASE="$TILES/regions"

# The regions: one per FAA sectional chart (areas pilots already know; later more charts for the
# same area can join its download), plus whole countries outside the US. Edit map-regions.json
# next to this script to add countries or split big ones into states (same "group").
REGIONS_FILE="${REGIONS_FILE:-$(dirname "$0")/map-regions.json}"
# Basemap is cut slightly larger than the chart so neighbouring downloads overlap at the edges.
PAD="${PAD:-0.1}"

command -v pmtiles >/dev/null || { echo "Install the pmtiles tool first:  brew install pmtiles"; exit 1; }
[ -f "$REGIONS_FILE" ] || { echo "Missing $REGIONS_FILE"; exit 1; }
REGIONS=()
while IFS= read -r line; do REGIONS+=("$line"); done < <(python3 -c '
import json, sys
pad = float(sys.argv[2])
for r in json.load(open(sys.argv[1]))["regions"]:
    w, s, e, n = r["bbox"]
    padded = ",".join(str(round(x, 4)) for x in (w - pad, max(s - pad, -85), e + pad, min(n + pad, 85)))
    exact = ",".join(str(x) for x in r["bbox"])
    iw, is_, ie, in_ = (float(x) for x in sys.argv[3].split(","))
    ifr = r.get("sectional") and w < ie and e > iw and s < in_ and n > is_
    print("|".join([r["id"], r["name"], r.get("group", ""), exact, padded, "yes" if r.get("sectional") else "no", "yes" if ifr else "no"]))
' "$REGIONS_FILE" "$PAD" "$IFR_BOUNDS")
echo "${#REGIONS[@]} regions from $REGIONS_FILE"

VERSION="$(basename "$WORLD" .pmtiles)+$(basename "$SECTIONAL" .pmtiles)+z$MAXZOOM"
mkdir -p "$OUT"
size() { stat -f%z "$1"; }
# extract SOURCE FILE ARGS...: writes to FILE.part and renames it only when complete, so a run
# that is stopped half-way never leaves a broken file that the next run would reuse.
# Retries a few times, since R2 occasionally answers with a one-off HTTP 500.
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
FAILED=0
json_str() { python3 -c 'import json,sys;print(json.dumps(sys.argv[1]))' "$1"; }

json_regions=""
for entry in "${REGIONS[@]}"; do
  IFS='|' read -r id name group bbox padded sectional ifr <<<"$entry"
  echo "==> $name"

  base="$id-basemap-$(basename "$WORLD" .pmtiles)-z$MAXZOOM.pmtiles"
  extract "$WORLD" "$OUT/$base" --bbox="$padded" --maxzoom="$MAXZOOM"
  sect="$id-sectional-$(basename "$SECTIONAL" .pmtiles).pmtiles"
  [ "$sectional" = "yes" ] && extract "$SECTIONAL" "$OUT/$sect" --bbox="$bbox"
  # IFR add-ons: optional, so a region is listed even if they are not built yet.
  ifrlo="$id-$(basename "$IFR_LOW")"
  ifrhi="$id-$(basename "$IFR_HIGH")"
  if [ "$ifr" = "yes" ] && [ "${SKIP_IFR:-}" != "yes" ]; then
    extract "$IFR_LOW" "$OUT/$ifrlo" --bbox="$bbox"
    extract "$IFR_HIGH" "$OUT/$ifrhi" --bbox="$bbox"
  fi
  # Leave a region out of the list until all its files are built.
  if [ ! -f "$OUT/$base" ] || { [ "$sectional" = "yes" ] && [ ! -f "$OUT/$sect" ]; }; then
    echo "    (left out of regions.json until its files are built)"
    continue
  fi
  files="{\"kind\":\"basemap\",\"level\":\"standard\",\"maxzoom\":$MAXZOOM,\"url\":\"$PUBLIC_BASE/$base\",\"bytes\":$(size "$OUT/$base")}"

  # Detailed level, only if that region's file has been published.
  detail="$DETAIL_BASE/$id.pmtiles"
  # Short time limits, so a slow answer from R2 can't stall the whole run.
  if [ "${SKIP_DETAIL:-}" != "yes" ] && headers="$(curl -sfI --connect-timeout 5 --max-time 15 "$detail")"; then
    bytes="$(printf '%s' "$headers" | tr -d '\r' | awk -F': ' 'tolower($1)=="content-length"{print $2}' | tail -1)"
    dzoom="$(pmtiles show "$detail" 2>/dev/null | awk -F': *' 'tolower($1) ~ /max ?zoom/{print $2; exit}')"
    echo "    + detailed: $detail (zoom ${dzoom:-?}, ${bytes:-?} bytes)"
    files="$files,{\"kind\":\"basemap\",\"level\":\"detailed\",\"maxzoom\":${dzoom:-15},\"url\":\"$detail\",\"bytes\":${bytes:-0}}"
  fi

  if [ "$sectional" = "yes" ]; then
    files="$files,{\"kind\":\"sectional\",\"url\":\"$PUBLIC_BASE/$sect\",\"bytes\":$(size "$OUT/$sect")}"
  fi
  # Optional add-ons: not part of the region download or its size; older apps that do not know
  # "optional" would download them too, so only list them once the app supports them.
  [ -f "$OUT/$ifrlo" ] && files="$files,{\"kind\":\"ifr-low\",\"optional\":true,\"url\":\"$PUBLIC_BASE/$ifrlo\",\"bytes\":$(size "$OUT/$ifrlo")}"
  [ -f "$OUT/$ifrhi" ] && files="$files,{\"kind\":\"ifr-high\",\"optional\":true,\"url\":\"$PUBLIC_BASE/$ifrhi\",\"bytes\":$(size "$OUT/$ifrhi")}"

  IFS=',' read -r w s e n <<<"$bbox"
  group_json=""
  [ -n "$group" ] && group_json=",\"group\":$(json_str "$group")"
  json_regions="$json_regions${json_regions:+,}{\"id\":\"$id\",\"name\":$(json_str "$name")$group_json,\"bbox\":[$w,$s,$e,$n],\"maxzoom\":$MAXZOOM,\"files\":[$files]}"
done

echo "{\"version\":\"$VERSION\",\"regions\":[$json_regions]}" | python3 -m json.tool >"$OUT/regions.json"
echo
echo "Built in $OUT:"
ls -lh "$OUT"
echo
echo "Total: $(du -sh "$OUT" | cut -f1) in $(ls "$OUT"/*.pmtiles | wc -l | tr -d ' ') files"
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
  echo "✔ Uploaded. The app lists these regions under Layers → Offline maps."
  echo "  Check: curl -s $PUBLIC_BASE/regions.json | head -c 300"
else
  echo
  echo "Not uploaded. To upload:  UPLOAD=yes OUT=\"$OUT\" bash scripts/make-map-regions.sh"
fi
