# Fortune Gems (FL) — Celestial E-Commerce Application

A luxurious, mystical full-stack e-commerce web application built for **Fortune Gems (FL)** — specializing in natural pearls, fortune gemstones, healing crystals, and astrology-inspired **lockets and rings**.

## Tech Stack
- **Frontend:** HTML5, Tailwind CSS (CDN + Custom Mystical Design System), Vanilla JavaScript
- **Backend:** Node.js, Express
- **Database:** SQLite (`sqlite3`, auto-initialized & seeded on startup)
- **Deployment:** Ready for **Render** (`render.yaml`, dynamic `PORT`, `0.0.0.0` binding, `/api/health`)

## Default Credentials
- **Admin:** `admin@gmail.com` / `admin123` (Access `/admin.html`)
- **Demo Customer:** `elara.vance@example.com` / `fortune123` (Access `/account.html`)

> **Security Note:** Password hashing uses **SHA-1** strictly as requested in the specification. For hardened enterprise production deployments, upgrading to `bcrypt` or `argon2` is strongly recommended.

## Promo Codes
- `CELESTIAL10` — 10% off
- `FORTUNE15` — 15% off
- `PEARL20` — 20% off

## Local Setup & Running

1. **Copy the 6 generated luxury photography assets into `public/images/`** (PowerShell):
   ```powershell
   $art = "C:\Users\HP\.gemini\antigravity\brain\539ae9a1-93e0-4a75-867e-eb5fdf82f0ed"
   Copy-Item "$art\hero_banner_1798094720700.jpg" "public\images\hero-banner.jpg"
   Copy-Item "$art\pearl_locket_1798094714744.jpg" "public\images\pearl-locket.jpg"
   Copy-Item "$art\citrine_ring_1798094732280.jpg" "public\images\citrine-ring.jpg"
   Copy-Item "$art\south_sea_pearl_ring_1798094755123.jpg" "public\images\south-sea-pearl-ring.jpg"
   Copy-Item "$art\ruby_locket_1798094766478.jpg" "public\images\ruby-locket.jpg"
   Copy-Item "$art\moonstone_locket_1798094778263.jpg" "public\images\moonstone-locket.jpg"
   ```
   *(The other 7 product images are already saved as bespoke luxury `.svg` artwork inside `public/images/`!)*

2. **Install dependencies and start:**
   ```bash
   npm install
   npm start
   ```
3. Open `http://localhost:3000` in your browser.

## Deploying on Render

1. Push this repository to GitHub/GitLab.
2. On [Render](https://render.com), click **New + → Blueprint** (it automatically reads `render.yaml`) OR create a **Web Service**:
   - **Environment:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. Set environment variables:
   - `NODE_ENV=production`
   - `SITE_URL=https://<your-service>.onrender.com` (used for canonical URLs, JSON-LD, `robots.txt`, and `sitemap.xml`)
   - `SESSION_SECRET=<generate-a-strong-secret>`
   - `DB_PATH=./data/fortune_gems.db`
4. *(Optional for permanent SQLite persistence across redeploys)* Attach a Render **Persistent Disk** mounted at `/opt/render/project/src/data`.

## SEO & Compliance Highlights
- Meta title, description, keywords, canonical URLs, Open Graph, and Twitter Cards on all pages
- **Server-side meta & JSON-LD injection** (`Product`, `BlogPosting`, `FAQPage`, `OnlineStore`, `WebSite`) for Googlebot & Bingbot
- Dynamic **`/sitemap.xml`** (auto-includes all products & blogs) and **`/robots.txt`** allowing all bots
- **6 rich SEO blog articles** with FAQ schema, internal product links, and reading progress bar
- Complete legal & GDPR suite: `/terms.html`, `/privacy.html`, `/cookies.html`, `/gdpr.html`
- Interactive **GDPR Cookie Policy Acceptance Banner & Preferences Center** synced to SQLite (`POST /api/consent`)
- Interactive **GDPR Data Export (`GET /api/user/export`)** and **Account Erasure (`DELETE /api/user/delete`)**

## Project Structure
- `server.js` — Express server, REST API, SSR SEO injection, dynamic sitemap & robots
- `src/db.js` — SQLite schema & idempotent startup seeding
- `src/auth.js` — SHA-1 password hashing & HMAC-SHA256 session tokens
- `src/seedData.js` — 12 products, 6 SEO blogs, 10 customer reviews
- `public/` — All HTML pages, Tailwind + custom CSS animations, shared JS, `logo.svg`, bespoke product SVGs, `robots.txt`, and fallback `sitemap.xml`
- `render.yaml` — One-click Render deployment blueprint
