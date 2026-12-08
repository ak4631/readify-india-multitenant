# Frontend deployment: admin.zerotham.com

This setup uses a Dockerized Next.js server bound to `127.0.0.1:3000`, with
host Nginx handling the public domain and HTTPS. Commands below assume an
Ubuntu/Debian VPS with Docker Engine and the Docker Compose plugin installed.
Run Docker commands from the `readify-india-multitenant` repository root.

The existing backend must already be running and reachable from the frontend
container. This deployment uses split hosting and does not run migrations.

## 1. Point DNS and prepare the host

Create a DNS **A** record for `admin.zerotham.com` pointing to the server's public
IPv4 address. Add an AAAA record only if the server has working public IPv6.
Allow inbound TCP ports **80 and 443** in the server/provider firewall. Keep
port 3000 private.

```bash
sudo apt-get update
sudo apt-get install -y nginx certbot python3-certbot-nginx
```

Nginx must own ports 80/443. If this server already uses Caddy for the backend
(as described in `backend/README.md`), use Nginx on a separate server/IP or migrate
the existing API virtual host to Nginx before switching web servers. Two host
proxies cannot bind the same ports on the same IP.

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
NEXTAUTH_URL=https://admin.zerotham.com
CHECKOUT_BASE_URL=https://admin.zerotham.com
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

## 4. Enable Nginx and HTTPS

```bash
sudo cp deploy/nginx/admin.zerotham.com.conf /etc/nginx/sites-available/admin.zerotham.com
sudo ln -s /etc/nginx/sites-available/admin.zerotham.com /etc/nginx/sites-enabled/admin.zerotham.com
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
sudo certbot --nginx -d admin.zerotham.com --redirect
sudo certbot renew --dry-run
```

Run `ln -s` only on first setup. DNS must resolve to this server and port 80 must
be reachable before running Certbot. Certbot adds the HTTPS listener,
certificate paths and HTTP-to-HTTPS redirect to the installed configuration.
After certificate issuance, retain that modified server configuration; copying
the HTTP template over it again would remove the TLS configuration.
Confirm the installed certificate renewal timer is enabled:

```bash
systemctl list-timers --all | grep certbot
curl -I https://admin.zerotham.com/login
```

Open `https://admin.zerotham.com` and verify staff login, a protected dashboard,
and a backend action/upload. The container health check only tests the frontend
login page; it does not verify backend connectivity or shared secrets.

## Updates and logs

After pulling the desired revision, rebuild with the same command from step 3.
There may be a brief interruption while the single frontend container restarts.

```bash
docker compose --env-file .env.frontend -f compose.frontend.yaml logs --tail=100 -f frontend
sudo tail -f /var/log/nginx/error.log
```

References: [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting)
and [Certbot Nginx setup](https://certbot.eff.org/instructions?ws=nginx&os=ubuntufocal).
