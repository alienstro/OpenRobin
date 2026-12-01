#!/usr/bin/env bash
# Print the app version for a release tag: "v1.2.3" gives "1.2.3". The tag "vdev" gives the version of package.json.
set -euo pipefail
TAG="${1:?Usage: release-version.sh <tag>}"
if [ "$TAG" = "vdev" ]; then
  node -p "require('./package.json').version"
else
  echo "${TAG#v}"
fi
