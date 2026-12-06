# SiteAttend Server + Admin Dashboard

## Start (Windows / Mac / Linux)
1. Install Node.js 18+ from https://nodejs.org
2. In this folder run:
   ```
   npm install
   npm start
   ```
3. The terminal prints two addresses:
   - **Dashboard**: http://localhost:3000  -> login `admin` / `admin123`
   - **For phone**: `http://192.168.x.x:3000` -> type this in the app (Login screen -> *Server address*)

Phone and computer must be on the same Wi-Fi. Allow Node through the firewall if asked.

## What the dashboard does
- **Overview** - today's present / late / on-site / not yet marked, live (auto-refresh 15 s)
- **Attendance** - filter by date, employee, site, status; open a record to see check-in/out selfies,
  GPS on a map, **edit times / site**, delete; **Export CSV**
- **Employees** - add / edit / disable, set password, choose which sites they may use
- **Sites & Locations** - **edit site location** by clicking the map / dragging the pin / searching a place,
  set the allowed radius. The app picks up changes the next time it opens or is pulled down to refresh
- **Settings** - shift start, "late after" time, geofence on/off (block marking outside the site radius)

## Data
- `data/db.json` - everything (employees, sites, attendance). Back this file up.
- `data/uploads/` - selfies.
- Change the admin login: `ADMIN_USER=boss ADMIN_PASS=secret npm start`
- Change port: `PORT=8080 npm start`

## Before real production use
This is a simple self-hosted server. For internet use put it behind HTTPS (e.g. a reverse proxy),
change the admin password, and hash employee passwords / use a real database.
