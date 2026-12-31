#!/usr/bin/env bash
# Fetches the two ZeroDev repositories at the commits the trial used, next to
# this folder, so the remappings below resolve. Their soldeer dependencies are
# committed in those repositories.
set -euo pipefail
cd "$(dirname "$0")"
fetch() {
  local url=$1 dir=$2 rev=$3
  if [ ! -d "$dir/.git" ]; then git clone --filter=blob:none "$url" "$dir"; fi
  git -C "$dir" checkout --quiet "$rev"
}
fetch https://github.com/zerodevapp/kernel-7579-plugins vendor/kernel-7579-plugins 4622836feb84f941ec359daf32bb1a51e1be3bff
fetch https://github.com/zerodevapp/kernel vendor/kernel c960b42d2ed4adb0d5328f6e762962debdf8e57a
cp vendor/kernel/test/utils/EntryPointLib.sol test/EntryPointLib.sol
