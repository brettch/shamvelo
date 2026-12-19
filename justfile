# List out all available commands
default:
    @just --list

# Run the full update process: update deps, check, confirm, deploy, commit and push
update:
    scripts/update.sh

# Update mise tools and bump npm dependency versions in app/package.json
update-deps:
    #!/usr/bin/env bash
    set -euo pipefail
    mise upgrade --bump
    cd app
    npx npm-check-updates -u

# Install dependencies and align the Dockerfile node pin (holds may be re-applied and this step retried)
install:
    #!/usr/bin/env bash
    set -euo pipefail
    cd app
    # strict-peer-deps: peer conflicts fail the install instead of being silently
    # overridden, so a successful install really means the versions work together —
    # that is what makes the version-holds gate reliable.
    npm install --strict-peer-deps
    node_version=$(mise list --current --json node | jq -r '.[0].version // empty')
    [ -n "$node_version" ] || { echo "ERROR: no node version from mise — is node pinned in .mise.toml?" >&2; exit 1; }
    sed -i.bak "s/node:[0-9][0-9.]*-alpine[0-9.]*/node:${node_version}-alpine/" Dockerfile && rm -f Dockerfile.bak

# Lint and run the tests (the test script builds first)
check:
    cd app && npm run lint && npm test

# Deploy to Cloud Run from the local source tree
deploy:
    #!/usr/bin/env bash
    set -euo pipefail
    cd app
    source .env
    gcloud run deploy shamvelo \
      --source . \
      --region australia-southeast1 \
      --memory 1Gi \
      --cpu 1 \
      --timeout 300 \
      --set-env-vars "TZ=${TZ},DATABASE_ID=${DATABASE_ID},STRAVA_REDIRECT_URI=${STRAVA_REDIRECT_URI},FIREBASE_API_KEY=${FIREBASE_API_KEY},FIREBASE_AUTH_DOMAIN=${FIREBASE_AUTH_DOMAIN},FIREBASE_PROJECT_ID=${FIREBASE_PROJECT_ID},CLOUD_TASKS_QUEUE=${CLOUD_TASKS_QUEUE},CLOUD_TASKS_LOCATION=${CLOUD_TASKS_LOCATION},CLOUD_TASKS_SERVICE_URL=${CLOUD_TASKS_SERVICE_URL}" \
      --update-secrets "STRAVA_CLIENT_ID=strava-client-id:latest,STRAVA_CLIENT_SECRET=strava-client-secret:latest,TASKS_AUTH_TOKEN=tasks-auth-token:latest" \
      --allow-unauthenticated
