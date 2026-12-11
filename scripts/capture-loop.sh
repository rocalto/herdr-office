#!/usr/bin/env bash
# Record the README's loop from the demo, in a throwaway Herdr home so none of your terminals show:
# docs/office-loop.webp (the animation), docs/office-loop.mp4 (the same as video) and
# docs/office-loop.png (the still fallback).
#
#   scripts/capture-loop.sh              set up, record, encode, clean up
#   scripts/capture-loop.sh stills       set up, save docs/office-panel.webp and docs/office-quota.webp, clean up
#   scripts/capture-loop.sh setup        set up and leave the window open (prints its home)
#   KEEP=1 scripts/capture-loop.sh       keep the window, the space and the frames afterwards
#
# The loop (about 10 s): an idle worker walks to the cooler, the first worker stops and turns to you
# under the red badge, then a click on that worker's desk opens their tab in the panel. The script
# drives the demo through the mod's demo-* commands (main.js, demoCommand), never the real pointer;
# the cursor is drawn onto the frames afterwards, at CLICK_X, CLICK_Y (fractions of the frame).
#
# The window has to be on screen while it records: macOS stops drawing a covered window or one on
# another Space, and `herdr-app shot` then repeats the last frame. The script opens it with `open`,
# which brings it to the front; leave it there for the 20 s or so the recording takes.
#
# Needs: Herdr.app (HERDR_APP), ffmpeg with libx264, img2webp, python3.
set -euo pipefail
case "${1:-}" in ""|setup|stills) ;; *) echo "usage: $0 [setup|stills]" >&2; exit 2 ;; esac
for tool in herdr-app ffmpeg ffprobe img2webp cwebp python3 bc; do
  command -v "$tool" >/dev/null || { echo "capture-loop: needs $tool" >&2; exit 1; }
done

REPO=$(cd "$(dirname "$0")/.." && pwd)
HERDR_APP=${HERDR_APP:-$HOME/Applications/Herdr.app}
[ -d "$HERDR_APP" ] || HERDR_APP=/Applications/Herdr.app
OUT=${OUT:-$REPO/docs}
FPS=${FPS:-12}            # output frames a second
WIDTH=${WIDTH:-1600}      # output width in px
LOOP_S=${LOOP_S:-10}      # recorded seconds
CLICK_X=${CLICK_X:-0.31} CLICK_Y=${CLICK_Y:-0.15}  # the asking worker's desk, as a fraction of the frame
ZOOM_STEPS=${ZOOM_STEPS:-1}  # zoom-in steps (x1.2 each) past Fit, so the room fills the frame
# The timeline, in seconds from the first frame. The walk starts before it: the cooler is at the
# far end of the room, and the loop shows the last steps, the drink and the start of the way back.
COOLER_LEAD=${COOLER_LEAD:-12} ASK_AT=${ASK_AT:-1.5} CLICK_AT=${CLICK_AT:-6}

home=$(mktemp -d "${TMPDIR:-/tmp}/office-capture.XXXXXX")
work="$home/.capture"
mkdir -p "$work/frames"
export HERDR_APP_HOME="$home"
space="" herdr_pid="" timeline=""
now() { date +%s.%N; }
do_() { herdr-app do "$@" >/dev/null; }
demo() { do_ "office.demo-$1"; }

cleanup() {
  [ -n "$timeline" ] && kill "$timeline" 2>/dev/null || true
  if [ -n "${KEEP:-}" ]; then echo "kept: HERDR_APP_HOME=$home (space $space, pid $herdr_pid)"; return; fi
  # Spaces live in herdr-core, which your own window shares: close the one the script made.
  [ -n "$space" ] && do_ space.close "{\"id\":\"$space\",\"confirmed\":true}" 2>/dev/null || true
  do_ app.quit 2>/dev/null || true
  if [ -n "$herdr_pid" ]; then sleep 1; kill "$herdr_pid" 2>/dev/null || true; fi
  rm -rf "$home"
}
trap cleanup EXIT

setup() {
  # The repo is laid out like a Herdr home: the mod, and the layout with "demo": true in every block of the office mod.
  mkdir -p "$home/mods" "$home/layouts" "$home/themes"
  cp -R "$REPO/mods/office" "$home/mods/"
  python3 - "$REPO/layouts/office.json" "$home/layouts/office.json" <<'PY'
import json, sys
tree = json.load(open(sys.argv[1]))
def walk(n):
    if isinstance(n, dict):
        if n.get("mod") == "office": n.setdefault("props", {})["demo"] = True
        for v in n.values(): walk(v)
    elif isinstance(n, list):
        for v in n: walk(v)
walk(tree)
json.dump(tree, open(sys.argv[2], "w"), indent=1)
PY
  cp "$REPO/layouts/office.svg" "$home/layouts/"
  cp "$REPO"/themes/*.json "$home/themes/"
  python3 -c 'import json,sys; print(json.dumps({"layout:office": json.load(open(sys.argv[1]))["layout:office"]}))' \
    "$REPO/keys.json" > "$home/keys.json"
  # No welcome and no "Updated" toast; the layout dark, in daylight, with motion on.
  echo '{"frame.welcomed": "skipped", "layout": "office"}' > "$home/shared.json"
  version=$(herdr-app --version | awk '{print $2}')
  echo "{\"last_run\": \"$version\", \"presented\": [\"$version\"]}" > "$home/update-notes.json"
  echo '{"appearance": "dark", "sounds": {"enabled": false}, "telemetry": false,
    "layouts": {"office": {"room_light": "day", "motion": "full", "rail": "show", "pane_gaps": "6"}}}' > "$home/settings.json"
  herdr-app check "$home/mods/office" >/dev/null

  # The window, in front and maximized, on the office layout.
  # Only the instance opened here is ever stopped: never one that was running before.
  local before up=""
  before=$(pgrep -f "$HERDR_APP/Contents/MacOS/Herdr" || true)
  open -n -a "$HERDR_APP" --env HERDR_APP_HOME="$home"
  for _ in $(seq 60); do herdr-app status >/dev/null 2>&1 && { up=1; break; }; sleep 0.5; done
  herdr_pid=$(pgrep -f "$HERDR_APP/Contents/MacOS/Herdr" | grep -vxF "${before:-none}" | tail -1 || true)
  [ -n "$up" ] && [ -n "$herdr_pid" ] || { echo "capture-loop: the Herdr window didn't start" >&2; exit 1; }
  do_ layout.switch --name office
  do_ window.maximize
  # The asking worker's session: a made-up agent waiting on a yes or no, for the panel to show.
  space=$(herdr-app do space.new "{\"name\":\"Demo\",\"folder\":\"$work\",\"argv\":[\"sh\",\"$REPO/scripts/demo-session.sh\"]}" |
    python3 -c 'import json,sys; print(json.load(sys.stdin).get("space",""))')
  do_ layout.hide '{"id":"office-panel"}'
  demo reset  # also stops the random outings: only the script moves people
  local z; for z in $(seq "$ZOOM_STEPS"); do do_ office.zoom-in; done
  sleep 3     # the room settles
}

# Shots as fast as the window gives them, each with its time, while the timeline runs beside.
record() {
  demo cooler
  sleep "$COOLER_LEAD"
  local t0 i=0
  t0=$(now)
  ( sleep "$ASK_AT"; demo ask
    sleep "$(echo "$CLICK_AT - $ASK_AT" | bc)"; demo open ) &
  timeline=$!
  : > "$work/times"
  while :; do
    local t; t=$(echo "$(now) - $t0" | bc)
    [ "$(echo "$t >= $LOOP_S" | bc)" = 1 ] && break
    herdr-app shot "$work/frames/$(printf %05d $i).png" >/dev/null
    echo "$i $t" >> "$work/times"
    i=$((i + 1))
  done
  wait "$timeline"; timeline=""
  echo "recorded $i frames in ${LOOP_S}s"
}

# Constant-rate frames (the nearest shot for each tick), scaled, with the cursor drawn in; then the
# WebP, the MP4 and the still.
encode() {
  python3 - "$work" "$FPS" "$LOOP_S" <<'PY'
import sys
work, fps, loop = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
shots = [(int(i), float(t)) for i, t in (l.split() for l in open(f"{work}/times"))]
with open(f"{work}/frames.txt", "w") as f:
    for k in range(int(loop * fps)):
        t = k / fps
        i = min(shots, key=lambda s: abs(s[1] - t))[0]
        f.write(f"file 'frames/{i:05d}.png'\nduration {1 / fps:.6f}\n")
    f.write(f"file 'frames/{i:05d}.png'\n")
# The pointer: an arrow, white with a dark edge, drawn at 4x and averaged down (PAM, RGBA).
S, W, H = 4, 15, 22
arrow = [(1, 1), (1, 17), (5, 13.5), (8, 20), (10.5, 19), (7.6, 12.6), (12.5, 12.6)]
def inside(x, y, poly):
    c = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1): c = not c
    return c
cx, cy = 5.5, 13
inner = [(cx + (x - cx) * 0.78, cy + (y - cy) * 0.82) for x, y in arrow]
px = bytearray()
for y in range(H):
    for x in range(W):
        r = g = b = a = 0
        for sy in range(S):
            for sx in range(S):
                fx, fy = x + (sx + 0.5) / S, y + (sy + 0.5) / S
                if inside(fx, fy, arrow):
                    a += 255
                    v = 255 if inside(fx, fy, inner) else 20
                    r += v; g += v; b += v
        n = S * S
        px += bytes([r // max(1, a // 255), g // max(1, a // 255), b // max(1, a // 255), a // n]) if a else bytes(4)
open(f"{work}/cursor.pam", "wb").write(f"P7\nWIDTH {W}\nHEIGHT {H}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n".encode() + px)
PY
  # The pointer glides in over 0.9 s, rests on the desk through the click, and leaves as the panel
  # opens (the room then re-fits, and the desk moves out from under it).
  local cs=1.6 x1 y1 h
  h=$(python3 -c "import sys; w0=int(sys.argv[1].split('x')[0]); print(round(int(sys.argv[1].split('x')[1]) * $WIDTH / w0))" \
    "$(ffprobe -v error -select_streams v -show_entries stream=width,height -of csv=s=x:p=0 "$work/frames/00000.png")")
  x1=$(echo "$CLICK_X * $WIDTH" | bc); y1=$(echo "$CLICK_Y * $h" | bc)
  local t0 t1; t0=$(echo "$CLICK_AT - 1.2" | bc); t1=$(echo "$CLICK_AT + 0.3" | bc)
  local glide="min(1,(t-$t0)/0.9)" ease
  ease="(1-pow(1-$glide,3))"
  ffmpeg -loglevel error -y -f concat -safe 0 -i "$work/frames.txt" -i "$work/cursor.pam" -filter_complex \
    "[0]fps=$FPS,scale=$WIDTH:-2:flags=lanczos[bg];[1]scale=iw*$cs:-1[cur];[bg][cur]overlay=x='$x1+140*(1-$ease)':y='$y1+90*(1-$ease)':enable='between(t,$t0,$t1)'" \
    -start_number 0 "$work/out-%04d.png"
  local n; n=$(ls "$work"/out-*.png | wc -l | tr -d ' ')
  local args=() k
  for k in $(seq 0 $((n - 1))); do args+=(-d "$((1000 / FPS))" "$work/out-$(printf %04d "$k").png"); done
  img2webp -loop 0 -kmax 120 -mixed -q 62 -m 6 "${args[@]}" -o "$OUT/office-loop.webp" >/dev/null
  ffmpeg -loglevel error -y -framerate "$FPS" -i "$work/out-%04d.png" -c:v libx264 -preset slow -crf 30 -pix_fmt yuv420p \
    -movflags +faststart "$OUT/office-loop.mp4"
  # The still: the panel open on the asking worker, from the end of the loop.
  cp "$work/out-$(printf %04d $((n - 3))).png" "$OUT/office-loop.png"
  # The gallery preview: full room before the pointer enters and opens the terminal panel.
  local preview_k; preview_k=$(python3 -c "print(max(0, min($n - 1, int(($t0 - 0.5) * $FPS))))")
  cp "$work/out-$(printf %04d "$preview_k").png" "$REPO/preview.png"
  ls -l "$OUT"/office-loop.* "$REPO/preview.png"
}

# Two stills for the README: the panel open on the asking worker's terminal, and the Quota Card.
still() { herdr-app shot "$work/$1.png" >/dev/null
  cwebp -quiet -q 82 -resize "$WIDTH" 0 "$work/$1.png" -o "$OUT/$1.webp"; }
stills() {
  demo ask; sleep 1.5
  demo open; sleep 3          # the panel slides in and the room re-fits beside it
  still office-panel
  do_ layout.hide '{"id":"office-panel"}'; demo reset; sleep 2
  do_ office.quota; sleep 2
  still office-quota
  do_ office.quota
  ls -l "$OUT"/office-panel.webp "$OUT"/office-quota.webp
}

setup
if [ "${1:-}" = setup ]; then KEEP=1; exit 0; fi
if [ "${1:-}" = stills ]; then stills; exit 0; fi
record
encode
