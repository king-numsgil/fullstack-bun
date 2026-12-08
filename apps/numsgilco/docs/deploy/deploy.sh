#!/usr/bin/env bash
# Deploys what is on origin/main: pull, install, build, migrate, then switch the server to
# the new build. Run on the droplet as the `numsgilco` user, who may restart the service (see
# README.md, "sudoers"):
#
#   ~/fullstack-bun/apps/numsgilco/docs/deploy/deploy.sh
#
# The server runs from a copy of a build, /srv/numsgilco/releases/<commit>, through the
# `current` symlink: building in dist/ never touches what is running, a failed step stops
# before the switch, and the previous releases stay for a rollback (README.md).
set -euo pipefail

HOME_DIR=/srv/numsgilco
REPO="$HOME_DIR/fullstack-bun"
APP="$REPO/apps/numsgilco"
RELEASES="$HOME_DIR/releases"
BUN="$HOME_DIR/.bun/bin/bun"
KEEP=5

cd "$REPO"
git fetch --quiet origin
# The clone is the deploy's own: anything changed in it by hand is thrown away.
git reset --hard --quiet origin/main
"$BUN" install --frozen-lockfile

cd "$APP"
"$BUN" run build

# The migrations read DATABASE_URL; the env file is the service's.
set -a
# shellcheck disable=SC1091
source /etc/numsgilco/env
set +a
"$BUN" run migrate

commit="$(git -C "$REPO" rev-parse --short HEAD)"
release="$RELEASES/$commit"
mkdir -p "$RELEASES"
rm -rf "$release"
cp -a "$APP/dist" "$release"
ln -sfn "$release" "$HOME_DIR/current"

sudo /usr/bin/systemctl restart numsgilco
for _ in $(seq 1 20); do
    if curl --fail --silent "http://127.0.0.1:${PORT}/api/health" > /dev/null; then
        echo "Deployed $(git -C "$REPO" log --oneline -1)"
        # Keep the last few releases, for a rollback.
        ls -1dt "$RELEASES"/*/ | tail -n +$((KEEP + 1)) | xargs -r rm -rf
        exit 0
    fi
    sleep 0.5
done
echo "The server does not answer on port ${PORT}: journalctl -u numsgilco -n 50" >&2
exit 1
