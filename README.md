# Echo Studio Booking (Next.js + Supabase, Cash Only)

This is a ready-to-deploy booking app for recording sessions. It uses:
- **Next.js** (frontend and API)
- **Supabase** (database)
- **Vercel** (hosting)

No online payments — you collect **cash** at the session.

---

## What you get
- Date & time picker with studio hours, buffers, blackout dates
- Session types with durations & prices (coupon support)
- Client details + notes, review, confirmation
- **Server-backed bookings** to prevent double-booking
- .ics download + Google Calendar add link
- Admin panel (local) to tweak hours, rules, session types

---

## 1) Create accounts
- GitHub (free): https://github.com
- Vercel (free): https://vercel.com
- Supabase (free): https://supabase.com

## 2) Create your database on Supabase
1. In Supabase, create a new project. Copy the **Project URL** and the **Service Role Key** (found in Project Settings → API).
2. Go to **SQL Editor** and run this SQL to create the `bookings` table:

```sql
create table if not exists public.bookings (
  id text primary key,
  start timestamptz not null,
  minutes integer not null,
  sessionId text not null,
  sessionName text not null,
  price numeric not null,
  finalPrice numeric not null,
  coupon text,
  client text not null,
  email text not null,
  phone text,
  notes text,
  created_at timestamptz default now()
);

-- Helpful index for time range queries
create index if not exists bookings_start_idx on public.bookings (start);
```

> We do overlap checks in the serverless function; you do **not** need a special constraint.

## 3) Get the code into a GitHub repo
1. Download this folder as a ZIP.
2. Create a new **GitHub repository** (e.g., `echo-booking-next`).
3. Upload all files to that repo (or initialize git locally and push).

## 4) Deploy to Vercel
1. In Vercel: **Add New → Project** → Import your GitHub repo.
2. When it asks for **Environment Variables**, add:
   - `SUPABASE_URL` → your Supabase Project URL (looks like `https://xxxxx.supabase.co`)
   - `SUPABASE_SERVICE_ROLE_KEY` → the Service Role Key (keep this secret; only used on server routes)
3. Click **Deploy**.

> After deploy, your site URL will look like: `https://your-app.vercel.app`

## 5) Test it (as a client)
- Open your site URL.
- Pick a date, time, session, and enter details.
- Click **Confirm booking** → the server checks for conflicts and saves.
- Add to your calendar with `.ics` or Google link.
- You collect **cash** at the end of the session.

## 6) Customize
Open `pages/index.jsx` and edit:
- Branding block: name, city, email, phone, timezone
- Session types: names, minutes, prices
- Admin PIN: `DEFAULT_SETTINGS.adminPin`
- Booking rules: lead times, buffer, etc.
- “What to expect” list for your policies/equipment

Commit and push; Vercel redeploys automatically.

## 7) Optional: Custom domain
- In Vercel Project → Settings → Domains → add your domain (e.g., `book.echostudio.com`).

## Notes
- Admin panel settings, blackout dates, etc. are local to your browser for now (not shared). Your bookings **are** on the server and protected from double-booking.
- You can later add email notifications or Google Calendar API if you want automated reminders.

Enjoy!
