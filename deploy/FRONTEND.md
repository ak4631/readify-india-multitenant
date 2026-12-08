# Frontend deployment: partner.zerotham.com

This setup uses a Dockerized Next.js server bound to `127.0.0.1:3000`, with
host Caddy handling the public domain and automatic HTTPS. Commands below assume an
Ubuntu/Debian VPS with Docker Engine and the Docker Compose plugin installed.
Run Docker commands from the `readify-india-multitenant` repository root.

The existing backend must already be running and reachable from the frontend
container. This deployment uses split hosting and does not run migrations.

## 1. Point DNS and prepare the host

Create a DNS **A** record for `partner.zerotham.com` pointing to the server's public
IPv4 address. Add an AAAA record only if the server has working public IPv6.
Allow inbound TCP ports **80 and 443** in the server/provider firewall. Keep
port 3000 private.

Use the existing Caddy host service for this domain, alongside the backend's
site block. Caddy obtains and renews certificates and redirects HTTP to HTTPS
automatically when DNS and reachable ports are configured.

## 2. Configure the frontend

```bash
cp deploy/frontend.env.example .env.frontend
chmod 600 .env.frontend
nano .env.frontend
```

Set `BACKEND_URL` to the real HTTPS backend origin, for example the API domain
you already deployed. `localhost` inside this container refers to the frontend
container itself. Using the backend's public HTTPS domain works whether the
backend runs on this VPS or another host.

Copy `BACKEND_SHARED_SECRET` and `NEXTAUTH_SECRET` from the existing backend.
Both must match exactly between services. On the backend also set:

```dotenv
NEXTAUTH_URL=https://partner.zerotham.com
CHECKOUT_BASE_URL=https://partner.zerotham.com
```

Apply those backend environment changes using its existing deployment procedure.
Keep database, SMTP, payment, Firebase and ImageKit credentials on the backend.
Do not copy the development `.env` into the image or frontend environment.

## 3. Build and start

```bash
docker compose --env-file .env.frontend -f compose.frontend.yaml up -d --build
docker compose --env-file .env.frontend -f compose.frontend.yaml ps
curl -I http://127.0.0.1:3000/login
```

`BACKEND_URL` is supplied at both build and runtime because Next.js embeds API
rewrites during the build. Rebuild the image whenever this URL changes.
Secrets are loaded only at runtime from `.env.frontend`.

## 4. Add the portal to Caddy

Back up the existing configuration, then edit it:

```bash
sudo cp -a /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before-admin
sudo nano /etc/caddy/Caddyfile
```

Append the contents of `deploy/caddy/partner.zerotham.com.caddy` to the existing
Caddyfile, preserving the backend and other site blocks. If an admin site block
already exists, update that block instead of adding a duplicate:

```caddyfile
partner.zerotham.com {
    request_body {
        max_size 5MB
    }
    reverse_proxy 127.0.0.1:3000 {
        header_up X-Real-IP {remote_host}
        flush_interval -1
    }
}
```

Caddy preserves the incoming host and sets forwarded host/protocol headers.
The body limit accommodates the app's 4300kb Server Action limit, and immediate
flushing preserves streaming responses. No separate certificate command is needed.

Validate the complete configuration before reloading the running service:

```bash
sudo caddy fmt --overwrite /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
curl -I https://partner.zerotham.com/login
```

This configuration assumes Caddy runs as a **host service**, matching the
frontend's loopback-only port mapping. If Caddy runs in Docker, attach it to a
shared Docker network with the frontend and proxy to `frontend:3000` instead;
`127.0.0.1` inside the Caddy container refers to Caddy itself. Keep Caddy's
certificate storage persistent and publish its ports 80/443.

Open `https://partner.zerotham.com` and verify staff login, a protected dashboard,
and a backend action/upload. The container health check only tests the frontend
login page; it does not verify backend connectivity or shared secrets.

## Updates and logs

After pulling the desired revision, rebuild with the same command from step 3.
There may be a brief interruption while the single frontend container restarts.

```bash
docker compose --env-file .env.frontend -f compose.frontend.yaml logs --tail=100 -f frontend
sudo journalctl -u caddy --since "30 minutes ago"
```

References: [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting)
and [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https) and
[Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).
