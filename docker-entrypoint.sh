#!/bin/sh
set -e
# Apply pending migrations on start unless RUN_MIGRATIONS=false (e.g. when a release step runs them).
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  node node_modules/prisma/build/index.js migrate deploy
fi
exec "$@"
