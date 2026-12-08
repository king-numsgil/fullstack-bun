# Deploying numsgil.co

numsgil.co runs on the droplet next to OpenWebUI and the old MCP server: nginx terminates HTTPS and proxies to the
Bun server on `127.0.0.1:4747`, which uses the droplet's Postgres over localhost and the R2 bucket for uploads.
Cloudflare only holds the DNS (no proxy).

| File                       | Goes to                                        |
| -------------------------- | ---------------------------------------------- |
| `nginx.conf`               | `/etc/nginx/sites-available/numsgil.co`        |
| `numsgilco.service`        | `/etc/systemd/system/numsgilco.service`        |
| `numsgilco-backup.service` | `/etc/systemd/system/numsgilco-backup.service` |
| `numsgilco-backup.timer`   | `/etc/systemd/system/numsgilco-backup.timer`   |
| `env.example`              | `/etc/numsgilco/env`, filled in                |
| `postgres.sql`             | run once with `psql`                           |
| `deploy.sh`                | run from the clone, for every deploy           |

Paths assume a user `numsgilco` with its home in `/srv/numsgilco`: the clone in `fullstack-bun/`, Bun in `.bun/`, the
running build in `current/` (a link into `releases/`), database dumps in `backups/`.

## Once

### The user, Bun and the clone

```sh
sudo useradd --system --create-home --home-dir /srv/numsgilco --shell /bin/bash numsgilco
sudo -iu numsgilco
curl -fsSL https://bun.sh/install | bash       # Bun in ~/.bun; the same version as in dev
git clone <the repository's URL> ~/fullstack-bun
exit
```

The clone needs read access to the repository: a deploy key (read-only) on GitHub if it is private.

### sudoers

`deploy.sh` restarts the service as `numsgilco`. Allow that one command, with `sudo visudo -f /etc/sudoers.d/numsgilco`:

```
numsgilco ALL=(root) NOPASSWD: /usr/bin/systemctl restart numsgilco
```

### Postgres

```sh
sudo -u postgres psql -v password='<a long random password>' -f postgres.sql
```

It makes a role and a database of their own, sorting text like dev (the builtin `C.UTF-8` locale; the file says what
to change on Postgres 16 or older). Check that `pg_hba.conf` lets `numsgilco` in from `127.0.0.1` with a password
(`host numsgilco numsgilco 127.0.0.1/32 scram-sha-256`): if every line there is `hostssl`, add `?sslmode=require` to
`DATABASE_URL` instead.

Once the Worker no longer reads this Postgres, close its port to the internet: numsgil.co only needs localhost.

### The environment file

```sh
sudo install -d -m 750 -o root -g numsgilco /etc/numsgilco
sudo install -m 640 -o root -g numsgilco env.example /etc/numsgilco/env
sudo nano /etc/numsgilco/env
```

`PUBLIC_ORIGIN` matters: nginx speaks plain HTTP to the server, and without it every sign-in from Claude would be
refused (its tokens are for `https://numsgil.co/mcp`), the Discord redirect would point to `http://`, and the browser's
POSTs would fail the origin check.

### Discord

In the Discord application's OAuth2 page, add the redirect `https://numsgil.co/auth/discord/callback` (keep the dev
one).

### Certificate

numsgil.co still points to the Worker, so an HTTP challenge would land there. Two ways:

- **Before switching**, with a DNS challenge through Cloudflare (`python3-certbot-dns-cloudflare`, an API token
  allowed to edit numsgil.co's DNS):
  `sudo certbot certonly --dns-cloudflare --dns-cloudflare-credentials /root/cloudflare.ini -d numsgil.co -d www.numsgil.co`
- **At the switch**: point the DNS first, then `sudo certbot certonly --webroot -w /var/www/html -d numsgil.co -d www.numsgil.co`
  with only the port 80 block of `nginx.conf` enabled. A few minutes without HTTPS.

If `/etc/letsencrypt/options-ssl-nginx.conf` does not exist (certbot's nginx plugin installs it), use the TLS lines
your other sites include.

### nginx and the services

```sh
sudo cp nginx.conf /etc/nginx/sites-available/numsgil.co
sudo ln -s /etc/nginx/sites-available/numsgil.co /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

sudo cp numsgilco.service numsgilco-backup.service numsgilco-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable numsgilco
sudo systemctl enable --now numsgilco-backup.timer
```

`pg_dump` (the backup) must be as new as the Postgres server.

### The first deploy

```sh
sudo -iu numsgilco /srv/numsgilco/fullstack-bun/apps/numsgilco/docs/deploy/deploy.sh
```

It builds, migrates the empty database, starts the server and checks `/api/health` on localhost. Before the DNS
moves, try the site from your machine by pointing numsgil.co at the droplet in your `hosts` file. Log in with
Discord: your account (`DISCORD_USER_ID`) becomes the admin.

### The Pathfinder rules

The migrations make the rules tables empty. Fill them from `data/codex.json`, checking it first:

```sh
sudo -iu numsgilco
cd ~/fullstack-bun/apps/numsgilco
~/.bun/bin/bun run import-rules --dry-run
set -a; source /etc/numsgilco/env; set +a
~/.bun/bin/bun run import-rules
```

Run it again whenever `codex.json` changes (after a deploy): rows are updated in place by their codex key, and the
table it prints says how many were added, changed and removed.

### The old spellbooks

Once the rules are in, copy the Worker's characters and spellbooks across, once. Each Worker user with a Discord
account becomes (or is matched to) the numsgil.co user of that Discord account. Look at the dry run's warnings
first: anything it cannot map (a spell or class gone from the codex) is left out and listed.

```sh
set -a; source /etc/numsgilco/env; set +a
export WORKER_DATABASE_URL='postgres://...'   # the Worker's database
~/.bun/bin/bun run import-spellbooks --dry-run
~/.bun/bin/bun run import-spellbooks
```

A second run leaves characters already copied as they are; `--replace` writes over them with the Worker's.

### The switch

1. In Cloudflare, remove the Worker's route on numsgil.co (the Worker itself stays, for the Pathfinder data).
2. Point `numsgil.co` and `www` (A records, DNS only) at the droplet. No AAAA record unless the droplet has IPv6:
   Claude's connector docs ask for IPv4.
3. Once the old records' TTL has passed, add numsgil.co to Claude: Claude Code with
   `claude mcp add --transport http numsgilco https://numsgil.co/mcp`, claude.ai as a custom connector with the same
   URL.

## Every deploy

Push to `main`, then:

```sh
sudo -iu numsgilco ~/fullstack-bun/apps/numsgilco/docs/deploy/deploy.sh
```

It stops at the first failure, before switching, so the running server keeps the previous build. Migrations run
before the switch: write them so the previous build still works on the migrated database.

## When something is wrong

- **Logs**: `journalctl -u numsgilco -f` (the server), `/var/log/nginx/error.log` (502s: the server is down).
- **Roll back** to an earlier build (the last five are kept; migrations are not undone):
    ```sh
    ls -t /srv/numsgilco/releases
    sudo -u numsgilco ln -sfn /srv/numsgilco/releases/<commit> /srv/numsgilco/current
    sudo systemctl restart numsgilco
    ```
- **Restore a dump**: `pg_restore --clean --if-exists -d "$DATABASE_URL" /srv/numsgilco/backups/<file>.dump` (server
  stopped first).
- **A restart** cancels Claude sign-ins in progress (they start again) and closes the app's WebSockets (pages
  reconnect by themselves). Nothing else is lost.
