#!/usr/bin/env bash
set -euo pipefail

# Converts a screen recording (.mp4, .mov, .webm) into an ultra-crisp GitHub README GIF
# using FFmpeg's 2-pass 256-color palettegen + sierra2_4a dithering pipeline.
#
# Usage:
#   ./scripts/to-gif.sh input.mp4 docs/demos/true-pii-redact.gif [width=1280] [fps=20]

if [ "$#" -lt 2 ]; then
  echo "Usage: $0 <input-video> <output.gif> [width=1280] [fps=20]"
  exit 1
fi

INPUT="$1"
OUTPUT="$2"
WIDTH="${3:-1280}"
FPS="${4:-20}"
PALETTE="$(mktemp /tmp/pdfno-palette-XXXXXX.png)"

trap 'rm -f "$PALETTE"' EXIT

mkdir -p "$(dirname "$OUTPUT")"

FILTERS="fps=${FPS},scale=${WIDTH}:-1:flags=lanczos"

ffmpeg -y -v warning -i "$INPUT" -vf "${FILTERS},palettegen=max_colors=256:stats_mode=diff" "$PALETTE"
ffmpeg -y -v warning -i "$INPUT" -i "$PALETTE" -lavfi "${FILTERS}[x];[x][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle" "$OUTPUT"

echo "Saved crisp high-quality GIF -> $OUTPUT ($(du -h "$OUTPUT" | cut -f1))"
