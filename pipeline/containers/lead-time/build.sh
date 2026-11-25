#!/usr/bin/env bash
# Build the image and write a job folder that pins it by digest, as CI would after pushing it.
#
#   containers/lead-time/build.sh <jobs dir>
#
# writes <jobs dir>/ticket_lead_time/job.toml and prints the image reference. Point the
# runner at the folder with --job-dir. A local build is pinned by image id (sha256:...); an image
# pushed to a registry would be pinned as <repository>@sha256:<digest> instead.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
jobs_dir=${1:?usage: build.sh <jobs dir>}
docker=${WAYMARK_DOCKER:-docker}

image=$("$docker" build --quiet --tag waymark-job-lead-time:dev "$here")
mkdir -p "$jobs_dir/ticket_lead_time"
cat >"$jobs_dir/ticket_lead_time/job.toml" <<TOML
description = "Each linked ticket's changes and lead time, added to the ticket as metadata (TypeScript)."
kind = "container"
image = "$image"
inputs = [
  "entities[type=ticket_change_link]",
  "entity_metadata[entity_type=ticket_change_link]",
  "entities[type=change]",
  "entity_metadata[entity_type=change]",
]
adds_to = "ticket"
TOML
echo "$image"
