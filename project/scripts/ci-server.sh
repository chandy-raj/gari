#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
set -euo pipefail
archive=pocketbase_0.40.6_linux_amd64.zip
mkdir -p .output/server-test
curl --fail --location --retry 3 "https://github.com/pocketbase/pocketbase/releases/download/v0.40.6/$archive" -o ".output/server-test/$archive"
(
  cd .output/server-test
  grep " $archive$" ../../server/checksums.txt | sha256sum --check
  unzip -q -o "$archive" pocketbase
)
POCKETBASE="$PWD/.output/server-test/pocketbase" node server/integration.mjs --browser
