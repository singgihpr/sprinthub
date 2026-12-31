# Deployment — Ubuntu VM with Docker

Sprint Hub runs as three containers behind one port:

| Service | Image / build | Exposed | Notes |
| --- | --- | --- | --- |
| `web` | `frontend/Dockerfile` → nginx:1.27-alpine | `8030` (container port 80) | Serves the CRA build, proxies `/api/` → `backend:8000`, SPA fallback |
| `backend` | `backend/Dockerfile` → python:3.11-slim | internal only | `uvicorn server:app` on 8000, non-root. Named volume `uploads` at `/data/uploads` holds task attachments |
| `mongo` | `mongo:7` | internal only | Named volume `mongo_data` |

Files that make this work: `docker-compose.yml`, `backend/Dockerfile`, `backend/.dockerignore`, `frontend/Dockerfile`, `frontend/.dockerignore`, `frontend/nginx.conf`, `.env.example`.

Because nginx proxies `/api/`, the frontend is built with `REACT_APP_BACKEND_URL=""` → the browser calls same-origin `/api/...`. No CORS, no second public port, no baked-in hostname.

Developing on a Mac? See [Local development on a Mac with OrbStack](#local-development-on-a-mac-with-orbstack). Running locally on an Intel Mac stuck on macOS 13 Ventura? See [Running locally on an older Intel Mac](#running-locally-on-an-older-intel-mac-macos-13-ventura-with-colima).

## 1. VM prerequisites

Ubuntu 22.04 or 24.04, 2 vCPU / 2 GB RAM minimum (4 GB comfortable — the CRA build is the memory hog; `NODE_OPTIONS=--max-old-space-size=2048` is already set in the frontend Dockerfile). Open inbound `22` and `8030` (or `80` and `443` instead if you add TLS in section 7) in the cloud firewall/security group.

## 2. Install Docker

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
newgrp docker          # or log out and back in
docker compose version # must print v2.x
```

## 3. Get the code onto the VM

Git (preferred):

```bash
git clone <your-repo-url> sprinthub && cd sprinthub
```

No remote? Copy from your machine instead:

```bash
rsync -az --exclude node_modules --exclude .venv --exclude .git \
  ./ user@VM_IP:sprinthub/
```

## 4. Configure environment

```bash
cd ~/sprinthub
cp .env.example .env
sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 32)|" .env
nano .env    # uncomment and set ADMIN_EMAIL / ADMIN_PASSWORD, optional email + cron keys
chmod 600 .env
```

| Var | Required | Purpose |
| --- | --- | --- |
| `DB_NAME` | yes | Mongo database name |
| `JWT_SECRET` | yes | Token signing key. Backend exits if missing. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | no | Seeded admin, defaults `widiardhana@gmail.com` / `Admin@1234` — **change these** |
| `SUPERADMIN_EMAILS` | no | Comma-separated emails that see and manage every account (menu All Users). They sign up with Google; `/auth/register` refuses them. `ADMIN_EMAIL` is a superadmin too, but only with a non-default `ADMIN_PASSWORD` |
| `APP_BASE_URL` | no | Public URL used in invite links. Invite emails are only sent when it is `https://` |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_ISSUER_URL` | no | Google sign-in; the issuer defaults to `https://accounts.google.com`. Also needs `APP_BASE_URL` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | no | SMTP email; takes precedence over the Emergent proxy when `SMTP_HOST` is set |
| `EMERGENT_EMAIL_KEY`, `EMAIL_FROM_NAME` | no | Transactional email via the Emergent proxy; with neither SMTP nor this key set, sending is skipped with a log warning |
| `WEBHOOK_CRON_SECRET` | no | Bearer token for the two `/api/cron/*` endpoints; they 401 without it |

`MONGO_URL` is set by compose (`mongodb://mongo:27017`) — do not put it in `.env`.

### Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com/), **APIs & Services → Credentials**, create an OAuth client ID of type **Web application**.
2. Add the authorized redirect URI `{APP_BASE_URL}/api/auth/oidc/callback`. It must match exactly, e.g. `https://yourdomain.com/api/auth/oidc/callback` or `http://localhost:8030/api/auth/oidc/callback`.
3. Set `APP_BASE_URL`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` in `.env`, then `docker compose up -d backend`.

On failure the user returns to `/login?error=google`; the reason is in `docker compose logs backend | grep "Google sign-in"`.

### Email with Brevo

The backend sends through any SMTP server when `SMTP_HOST` is set; the Emergent proxy is then ignored. With [Brevo](https://www.brevo.com):

1. In Brevo, **Senders, Domains & Dedicated IPs**: add and verify your sending domain (SPF and DKIM DNS records). Unverified senders get rejected or land in spam.
2. **SMTP & API → SMTP**: note the SMTP login (`xxxx@smtp-brevo.com`) and generate an SMTP key. The SMTP key is not the same as the API key.
3. In `.env`:

   ```
   SMTP_HOST=smtp-relay.brevo.com
   # use 2525 on Linode, see below
   SMTP_PORT=587
   SMTP_USER=xxxx@smtp-brevo.com
   SMTP_PASS=<Brevo SMTP key>
   EMAIL_FROM=noreply@yourdomain.com
   EMAIL_FROM_NAME=SprintHub
   APP_BASE_URL=https://yourdomain.com
   ```

4. Apply with `docker compose up -d backend`. `docker compose restart` does not re-read `.env`.

Notes:

- Ports: the backend uses STARTTLS, so use `587` or `2525`, not `465`.
- Linode blocks outbound SMTP ports (25, 465, 587) on new accounts by default. Use `SMTP_PORT=2525`, or ask Linode support to lift the restriction.
- Invite emails are only sent when `APP_BASE_URL` starts with `https://`. Locally (`http://localhost:8030`) they are skipped.
- Test: invite a member from the app, then `docker compose logs backend | grep -i smtp`. No output means no errors.

## 5. Build and start

```bash
docker compose build          # first run: ~5-10 min (npm ci + craco build)
docker compose up -d
docker compose ps             # mongo + backend should reach "healthy"
```

First backend start seeds the admin user, an "Acme Corp" org, and sample projects/sprints/tasks.

## 6. Verify

```bash
curl -I http://localhost:8030/                     # 200, index.html
curl -s http://localhost:8030/api/docs -o /dev/null -w '%{http_code}\n'   # 200
docker compose logs backend | grep -i "startup complete"
```

Then browse to `http://VM_IP/` and log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

Google sign-in works once `OIDC_*` and `APP_BASE_URL` are set and you browse through `APP_BASE_URL` (see "Google sign-in"); otherwise use email/password.

## 7. TLS (optional)

Terminates in front of `web`; nothing in the stack changes.

```bash
sudo apt install -y caddy
sudo tee /etc/caddy/Caddyfile >/dev/null <<'EOF'
your.domain.tld {
    reverse_proxy localhost:8030
}
EOF
sudo systemctl reload caddy
```

Open `80` and `443` (Caddy needs `80` for the certificate challenge and the HTTPS redirect) and close `8030`, point DNS at the VM, Caddy fetches and renews the cert.

## 8. Cron jobs

Three jobs need a scheduler: `spawn-recurring` creates the next occurrence of repeating tasks (daily, weekly, monthly), `weekly-digest` emails the overdue summary, and `due-reminders` sends in-app deadline reminders (Inbox → Deadlines). Both need `WEBHOOK_CRON_SECRET` in `.env` (`openssl rand -hex 32`). `ops/run-cron.sh <job>` reads the secret from `.env` and calls the endpoint; the `X-Webhook-Id` it sends is the job name plus the WIB date, so a second run the same day does nothing.

Install once on the server:

```bash
cat > /etc/cron.d/sprinthub-cron <<'CRON'
# 00:05 WIB = 17:05 UTC: repeating tasks for the new day
5 17 * * * root /opt/sprinthub/ops/run-cron.sh spawn-recurring >> /var/log/sprinthub-cron.log 2>&1
# Monday 08:00 WIB = Monday 01:00 UTC: weekly digest email
0 1 * * 1 root /opt/sprinthub/ops/run-cron.sh weekly-digest >> /var/log/sprinthub-cron.log 2>&1
# 07:00 WIB = 00:00 UTC: in-app reminders for tasks due today/tomorrow or overdue since yesterday
0 0 * * * root /opt/sprinthub/ops/run-cron.sh due-reminders >> /var/log/sprinthub-cron.log 2>&1
CRON
```

Check with `tail /var/log/sprinthub-cron.log`. Dates for repeating tasks use `APP_TIMEZONE` (default `Asia/Jakarta`). A new occurrence copies the latest task of its series (title, description, assignees, watchers, tags, checklist with items unchecked, points, custom fields, sprint, estimate), so edit the latest task to change the following ones.

## 9. Operations

```bash
docker compose logs -f backend          # or web / mongo
docker compose restart backend
docker compose down                     # stop, keep data
docker compose up -d --build            # redeploy after git pull
docker system prune -f                  # reclaim disk from old images
```

Redeploy:

```bash
git pull && docker compose build && docker compose up -d
```

Backup Mongo (volume survives `down`, but take real dumps):

```bash
docker compose exec -T mongo mongodump --archive --gzip --db sprinthub > backup-$(date +%F).gz
# restore:
gunzip -c backup-2026-01-01.gz | docker compose exec -T mongo mongorestore --archive --gzip
```

Task attachments live in the `uploads` volume, not in Mongo, so `deploy.sh` does not back them up. Each file is limited to 25 MB and each workspace to `ATTACHMENT_QUOTA_MB` (default 2048).

`ops/backup-uploads.sh` takes a daily snapshot into `/root/backups/uploads/YYYY-MM-DD` and keeps the last 14. Unchanged files are hard links, so a snapshot only costs the space of new files. It skips (and logs) when less than 2 GB is free. Install it once on the server:

```bash
cat > /etc/cron.d/sprinthub-uploads <<'CRON'
# 02:30 WIB = 19:30 UTC
30 19 * * * root flock -n /run/sprinthub-uploads.lock /opt/sprinthub/ops/backup-uploads.sh >> /var/log/sprinthub-uploads-backup.log 2>&1
CRON
```

Check: `tail /var/log/sprinthub-uploads-backup.log` and `ls /root/backups/uploads`. Restore one snapshot (the files belong to the container user, uid 10001):

```bash
rsync -a /root/backups/uploads/2026-01-01/ /var/lib/docker/volumes/sprinthub_uploads/_data/
chown -R 10001 /var/lib/docker/volumes/sprinthub_uploads/_data
```

These snapshots sit on the same disk as the app. They protect against deleted files, not against losing the server: for that, also enable Linode Backups or copy `/root/backups` off the server.

## Disk space

Container logs are capped at 3 files of 10 MB per service (`logging` in `docker-compose.yml`). Every deploy also adds Docker build cache, so a weekly job on the server removes cache not used for 7 days. It covers all apps on the host and does not touch images, containers or volumes. Install it once:

```bash
cat > /etc/cron.d/docker-build-cache <<'CRON'
# Sunday 03:00 WIB = Saturday 20:00 UTC
0 20 * * 6 root docker builder prune -af --filter until=168h 2>&1 | tail -1 >> /var/log/docker-build-cache.log
CRON
```

Check: `docker system df` and `tail /var/log/docker-build-cache.log`.

## Deploy from local

Production (`sprinthub.salamsolusi.com`) is a git checkout in `/opt/sprinthub` on the Linode, behind the host nginx (TLS via Certbot, `proxy_pass http://127.0.0.1:8030`). The `web` port is bound to `127.0.0.1` so it is only reachable through nginx.

One-time setup on your machine:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519_linode
ssh-copy-id -i ~/.ssh/id_ed25519_linode.pub root@<linode-ip>
cat >> ~/.ssh/config <<'CFG'

Host sprinthub-prod
  HostName <linode-ip>
  User root
  IdentityFile ~/.ssh/id_ed25519_linode
  IdentitiesOnly yes
CFG
ssh sprinthub-prod true   # must return without a password prompt
```

Workflow: change and test locally, `git commit`, `git push`, then:

```bash
./deploy.sh
```

`deploy.sh` refuses to run with uncommitted changes or when `HEAD` is not `origin/main`. On the server it dumps Mongo to `~/backups/sprinthub-<date>-<sha>.gz` (keeps the last 10), runs `git pull --ff-only`, rebuilds, restarts, waits for the backend healthcheck, and finally checks the HTTPS URL returns 200. Override `DEPLOY_HOST`, `DEPLOY_DIR` or `DEPLOY_URL` for another server.

It also refuses `feat`/`fix` commits made after the last change to `frontend/src/content/releases.js`: add a release entry first (and update the guide and test scenarios, see `CLAUDE.md`). For an urgent hotfix, run `SKIP_RELEASE_CHECK=1 ./deploy.sh` and add the notes afterwards.

Rollback:

```bash
ssh sprinthub-prod
cd /opt/sprinthub && git checkout <previous-sha> && docker compose up -d --build
# only if data must go back too:
gunzip -c ~/backups/<file>.gz | docker compose exec -T mongo mongorestore --archive --gzip --drop
```

Then `git checkout main` on the server before the next `./deploy.sh`.

## 10. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `docker compose build` fails on `npm ci` fetching `@emergentbase/visual-edits` | devDependency served from `assets.emergent.sh`; VM needs outbound HTTPS. It is unused in production builds — `npm pkg delete devDependencies.@emergentbase/visual-edits && npm install --package-lock-only` if the host stays unreachable. |
| Frontend build killed / exit 137 | OOM. Bigger VM, or build the image on your machine and `docker save`/`docker load` it onto the VM. |
| `backend` exits immediately, `KeyError: 'JWT_SECRET'` | `.env` missing or not readable by compose. It must sit next to `docker-compose.yml`. |
| `502 Bad Gateway` from nginx | backend unhealthy or still starting: `docker compose logs backend`. |
| `413 Request Entity Too Large` on an upload | Attachments allow 25 MB. Both `frontend/nginx.conf` and the host reverse proxy need `client_max_body_size 26m;` (nginx defaults to 1m). |
| Deep link (e.g. `/tasks`) 404s after redeploy | nginx SPA fallback missing — confirm `frontend/nginx.conf` was copied into the image. |
| Emails not sent | Neither `SMTP_HOST` nor `EMERGENT_EMAIL_KEY` set; backend logs `No SMTP_HOST or EMERGENT_EMAIL_KEY configured; skipping email send`. Invite emails also need an `https://` `APP_BASE_URL`. |
| `SMTP send failed: ... timed out` | Outbound SMTP port blocked (Linode does this by default). Set `SMTP_PORT=2525` and run `docker compose up -d backend`. |
| `SMTP send failed: (535, ...)` | Wrong `SMTP_USER` / `SMTP_PASS`. Use the Brevo SMTP login and SMTP key, not the account email or API key. |
| Reset everything | `docker compose down -v` deletes the Mongo and `uploads` volumes. Irreversible. |

## Notes on the backend image

`backend/Dockerfile` installs an explicit dependency list rather than `requirements.txt`. That file pins `emergentintegrations==0.2.0`, a private Emergent.sh SDK that is not on PyPI (404) and is not imported by `server.py`, so `pip install -r requirements.txt` fails outright. It also omits `httpx` and `Pillow`, both of which `server.py` imports, and carries unused heavy packages (pandas, numpy, boto3, jq, typer, plus pytest/black/flake8/mypy). If `requirements.txt` is ever fixed, switch the Dockerfile back to `pip install --no-cache-dir -r requirements.txt`.

## Local development on a Mac with OrbStack

[OrbStack](https://orbstack.dev) provides `docker` and `docker compose`. Open it once to finish its setup, then open a new terminal.

Create `.env` as in section 4 with `APP_BASE_URL=http://localhost:3000` and your own `ADMIN_EMAIL` / `ADMIN_PASSWORD`. Leave the `SMTP_*`, `OIDC_*` and `EMERGENT_EMAIL_KEY` values empty, so that development never sends real email. Then, from the repo root:

```bash
export COMPOSE_FILE=docker-compose.yml:docker-compose.dev.yml   # for this terminal
docker compose up -d            # first start: npm ci takes a minute or more
docker compose logs -f web      # ready at "webpack compiled"
docker compose stop             # stop, keep data
docker compose down -v          # reset: deletes the local database and uploads
```

- App: http://localhost:3000 (the dev server passes `/api` to the backend). API docs: http://localhost:8000/docs.
- Edits in `frontend/src` and `backend/server.py` reload on their own.
- To check the production build on http://localhost:8030, run `docker compose -f docker-compose.yml up -d --build`. It replaces the development containers and uses the same local data.

Never set `COMPOSE_FILE` on the server: production uses `docker-compose.yml` alone.

## Running locally on an older Intel Mac (macOS 13 Ventura) with Colima

Docker Desktop requires macOS 14 or later since 4.49 (4.48 was the last to install on macOS 13), and Docker only offers downloads for releases from the last six months. Homebrew no longer ships bottles for macOS 13 either. On such a machine, run the same compose stack on [Colima](https://github.com/abiosoft/colima) with official prebuilt binaries and QEMU from MacPorts.

Tested on an Intel Core i5 (AVX2), macOS 13.7.8, 8 GB RAM, with Colima 0.10.3, Lima 2.3.1, Docker CLI 29.10.1, Docker Compose 5.8.1, MacPorts 2.12.7 and QEMU 11.1.4.

### 1. Install the Docker CLI, Compose, Colima and Lima

Download into an empty folder and verify checksums before installing:

```bash
mkdir -p ~/Downloads/colima-setup && cd ~/Downloads/colima-setup
G=https://github.com
curl -fsSLO $G/abiosoft/colima/releases/download/v0.10.3/colima-Darwin-x86_64
curl -fsSLO $G/abiosoft/colima/releases/download/v0.10.3/colima-Darwin-x86_64.sha256sum
curl -fsSLO $G/lima-vm/lima/releases/download/v2.3.1/lima-2.3.1-Darwin-x86_64.tar.gz
curl -fsSLO $G/lima-vm/lima/releases/download/v2.3.1/SHA256SUMS
curl -fsSLO $G/docker/compose/releases/download/v5.8.1/docker-compose-darwin-x86_64
curl -fsSLO $G/docker/compose/releases/download/v5.8.1/docker-compose-darwin-x86_64.sha256
curl -fsSLO https://download.docker.com/mac/static/stable/x86_64/docker-29.10.1.tgz

shasum -a 256 -c colima-Darwin-x86_64.sha256sum
grep 'lima-2.3.1-Darwin-x86_64.tar.gz$' SHA256SUMS | shasum -a 256 -c
cat docker-compose-darwin-x86_64.sha256; shasum -a 256 docker-compose-darwin-x86_64   # hashes must match
```

Install. `/usr/local` itself is not user-writable, so Lima goes into `~/.local` (make sure `~/.local/bin` is on `PATH`):

```bash
install -m 755 colima-Darwin-x86_64 /usr/local/bin/colima
mkdir -p ~/.local && tar -xzf lima-2.3.1-Darwin-x86_64.tar.gz -C ~/.local
tar -xzf docker-29.10.1.tgz && install -m 755 docker/docker /usr/local/bin/docker
mkdir -p ~/.docker/cli-plugins && install -m 755 docker-compose-darwin-x86_64 ~/.docker/cli-plugins/docker-compose
colima version; limactl --version; docker --version; docker compose version
```

### 2. Install QEMU 7+ via MacPorts

Colima's `vz` VM type does not work here: on Intel Macs it needs macOS 15.5+ to boot current Linux kernels. The `qemu` VM type needs QEMU 7.0 or later (an old Homebrew QEMU 6.x is rejected with `QEMU 6.2.0 is too old, 7.0.0 or later required`).

1. Install MacPorts from the Ventura package: https://github.com/macports/macports-base/releases/download/v2.12.7/MacPorts-2.12.7-13-Ventura.pkg (open it in Finder, or `sudo installer -pkg <file> -target /` in Terminal.app). The installer prepends `/opt/local/bin` to `PATH` in your shell profile.
2. In Terminal.app (sudo needs a real terminal for the password):

   ```bash
   sudo /opt/local/bin/port -N install qemu
   ```

`/opt/local/bin` must come before `/usr/local/bin` in `PATH` so Lima picks the new QEMU over any old Homebrew one. Open a new terminal, or `export PATH=/opt/local/bin:$PATH`.

### 3. Start Colima

```bash
colima start --vm-type qemu --cpu 2 --memory 4 --disk 30
docker run --rm hello-world
```

The disk is a sparse qcow2 image and only grows as used. First start downloads and unpacks a ~3.5 GB Linux image. If a start fails part-way, `colima delete -f` before retrying; otherwise it fails with `cannot restart, VM not previously started`.

### 4. Build and run

Create `.env` as in section 4. For local use, set `APP_BASE_URL=http://localhost:8030`. Invite emails are only sent when `APP_BASE_URL` is `https://`, so locally they are skipped. Then:

```bash
docker compose build      # slow on a dual-core under QEMU
docker compose up -d
```

Open http://localhost:8030.

### Day to day

```bash
colima start                         # after a reboot; containers restart on their own
docker compose down && colima stop   # stop the app and free the VM's RAM
```
