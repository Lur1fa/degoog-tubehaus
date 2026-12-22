#!/bin/sh
# degoog installs each extension folder on its own, so each keeps a copy of lib/tubehaus.js
# Run this after editing lib/tubehaus.js
set -eu
cd "$(dirname "$0")/.."
for dir in engines/tubehaus-videos plugins/tubehaus-commands autocomplete/tubehaus-suggestions; do
  cp lib/tubehaus.js "$dir/tubehaus.js"
done
echo "lib/tubehaus.js copied to every extension folder"
echo "Bump the version in package.json of each extension whose behavior changed: degoog offers updates by version only"
