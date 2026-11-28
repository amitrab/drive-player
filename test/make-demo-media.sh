#!/usr/bin/env bash
# Regenerates the demo media used for store screenshots (SHOTS=1 node test/mock-drive.mjs).
# Output is gitignored. Requires ffmpeg.
set -euo pipefail
cd "$(dirname "$0")/media"
mkdir -p thumbs
i=0
for pair in "0x2b5876 0x4e4376 0xf09819" "0x11998e 0x38ef7d 0x0f2027" "0xff512f 0xdd2476 0x2c3e50" "0x396afc 0x2948ff 0x00c6ff" "0xf7971e 0xffd200 0x8e2de2" "0x232526 0x414345 0x56ab2f" "0xee0979 0xff6a00 0x1a2a6c" "0x00b4db 0x0083b0 0xb21f1f" "0x654ea3 0xeaafc8 0x134e5e" "0x1f4037 0x99f2c8 0xcb2d3e"; do
  i=$((i+1)); set -- $pair
  ffmpeg -loglevel error -y -f lavfi -i "gradients=s=640x360:d=1:seed=$((i*53)):speed=0.01:c0=$1:c1=$2:c2=$3:nb_colors=3" -frames:v 1 -q:v 3 "thumbs/t$i.jpg"
done
# 4:12 long, matching the first demo video's listed duration
ffmpeg -loglevel error -y -f lavfi -i "gradients=s=1280x720:r=10:d=252:seed=111:speed=0.01:c0=0x2b5876:c1=0xf09819:c2=0x4e4376:nb_colors=3" \
  -f lavfi -i "sine=frequency=220:duration=252" -vf format=yuv420p -c:v libx264 -preset veryfast -crf 30 -c:a aac -b:a 32k -movflags +faststart demo.mp4
