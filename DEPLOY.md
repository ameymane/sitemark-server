# Put the server online for a client demo

## Option A – Render.com (free, permanent URL, ~10 minutes)
1. Put the `server/` folder in a GitHub repo (new repo, upload the folder contents).
2. render.com -> New -> Blueprint (or Web Service) -> pick the repo. `render.yaml` sets everything.
3. After deploy you get `https://siteattend-xxxx.onrender.com`.
   - Dashboard: that URL, login `admin` / the ADMIN_PASS you set.
   - Free plan sleeps after ~15 min idle (first open takes ~30 s) and data resets on redeploy.
     Open the URL a few minutes before the demo. `SEED_DEMO=1` refills sample data automatically.
     For permanent data use a paid plan with a disk (set DATA_DIR to the disk path).

## Option B – Quick tunnel from your own laptop (no account, 2 minutes)
1. Start the server: `npm start`
2. Install cloudflared (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
3. Run: `cloudflared tunnel --url http://localhost:3000`
4. It prints `https://something.trycloudflare.com` - that is your public URL.
   Laptop must stay on; URL changes every time you restart the tunnel.

## Build the app with the URL baked in (client never types anything)
    flutter build apk --release --dart-define=SERVER_URL=https://siteattend-xxxx.onrender.com
APK: `build/app/outputs/flutter-apk/app-release.apk` - send it to the client's phone and install.
Demo employees: EMP001 / EMP002 / EMP003, password 1234.
