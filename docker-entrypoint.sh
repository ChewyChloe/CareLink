#!/bin/sh
set -e
# Apply pending migrations on start unless RUN_MIGRATIONS=false (e.g. when a release step runs them).
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  node node_modules/prisma/build/index.js migrate deploy
fi
# Put the LINE rich menu in place when its picture or tap areas changed (skipped when LINE already
# has it). Never blocks the app from starting. Set RICH_MENU_SETUP=false to turn it off.
if [ "${RICH_MENU_SETUP:-true}" = "true" ] && [ -n "$LINE_CHANNEL_ACCESS_TOKEN" ]; then
  node dist/scripts/setup-rich-menu.js --if-changed || echo "rich menu setup skipped (see the error above)"
fi
exec "$@"
