# SiteMark Server + Admin Dashboard

## Start (Windows / Mac / Linux)
1. Install Node.js 18+ from https://nodejs.org
2. In this folder run:
   ```
   npm install
   npm start
   ```
3. The terminal prints two addresses:
   - **Dashboard**: http://localhost:3000 (login `admin` / `admin123`, change it, see below)
   - **For phone**: `http://192.168.x.x:3000` (enter in the app: Login screen -> *Server address*)

Phone and computer must be on the same Wi-Fi. Allow Node through the firewall if asked.

## Dashboard
- **Overview**: today's present / late / on-site / not yet marked, 7-day trend, attendance rate (live, 15 s)
- **Attendance**: filter by date, employee, site, status; open a record for selfies, GPS map, edit, delete; **Export CSV**
- **Employees**: add / edit / disable, set password, choose allowed sites
- **Sites & Locations**: set location on the map, search a place, set allowed radius
- **Settings**: shift start, late-after time, geofence on/off

## Data
- `data/db.json` holds everything. Back it up. `data/uploads/` holds selfies.
- Change admin login: `ADMIN_USER=boss ADMIN_PASS=secret npm start`
- Change port: `PORT=8080 npm start`

## Before real production use
Put it behind HTTPS, change the admin password, hash employee passwords, and use a real database.
