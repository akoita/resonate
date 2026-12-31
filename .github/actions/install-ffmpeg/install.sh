#!/usr/bin/env bash
set -uo pipefail
debs="$HOME/ffmpeg-debs"
# Cache hit: every package ffmpeg needed on this image is here, so
# apt installs them without touching the network.
if compgen -G "$debs/*.deb" > /dev/null \
  && timeout 120 sudo apt-get install -y --no-install-recommends "$debs"/*.deb \
  && command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null; then
  echo "ffmpeg installed from the package cache"
  echo "fetched=false" >> "$GITHUB_OUTPUT"
  exit 0
fi
apt_opts=(-o Acquire::Retries=3 -o Acquire::http::Timeout=20 -o Acquire::https::Timeout=20)
fetch() {
  timeout 180 sudo apt-get "${apt_opts[@]}" update \
    && sudo rm -f /var/cache/apt/archives/*.deb \
    && timeout 180 sudo apt-get "${apt_opts[@]}" install -y --no-install-recommends ffmpeg
}
if ! fetch; then
  echo "::notice title=ffmpeg mirror::Runner mirror failed; retrying against archive.ubuntu.com"
  sudo sed -i -E 's#https?://[a-z0-9.-]*\.?archive\.ubuntu\.com#http://archive.ubuntu.com#g' \
    /etc/apt/sources.list /etc/apt/sources.list.d/*.sources /etc/apt/sources.list.d/*.list 2>/dev/null || true
  fetch || exit 1
fi
command -v ffmpeg && command -v ffprobe || exit 1
mkdir -p "$debs"
cp /var/cache/apt/archives/*.deb "$debs"/ 2>/dev/null || true
echo "fetched=true" >> "$GITHUB_OUTPUT"
