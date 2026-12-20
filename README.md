# Telaris (website + Hub in one Cloudflare project)

One project, one deploy:

| Address | What it is | Who can use it |
|---|---|---|
| `/` | The public Telaris website | Everyone |
| `/admin/` | Telaris Hub: calendar, library, leads, **Inbox**, **Website editor**, Security | You, after logging in |
| `/api/public/*` | What the website reads and the form posts to | Everyone (limited) |
| `/api/admin/*` | The Hub's data | Logged-in owner only |

The website editor lets you change the headline, the sentence under it, the poster, WhatsApp, email, social links and footer,
and add, remove, hide, reorder and restyle the service cards and the "how a project works" steps. Images come from the posters
that ship with the site or from your Library. Messages sent through the website's "Start a project" form land in the Inbox.

## Try it on your computer

```
npm install
copy .dev.vars.example .dev.vars        (Mac/Linux: cp .dev.vars.example .dev.vars) then edit the two values
npm run db:local
npm run dev
```

Open http://localhost:8787 (site) and http://localhost:8787/admin/ (Hub). The setup code is the `SETUP_CODE` in `.dev.vars`.
Tests (fresh database, dev server running): `npm test`. The hostname lock has its own test: start the server with
`npx wrangler dev --port 8787 --var ADMIN_HOST:hub.test` and run `npm run test:hostgate`.

## Put it online with Cloudflare (from GitHub, no command line needed)

1. Push this folder to a **private** GitHub repo. In the Cloudflare dashboard go to Workers & Pages > Create > Import a repository.
   Deploy command: `npx wrangler deploy`. The first build creates the database (`telaris_hub`) and the image bucket
   (`telaris-hub-media`) by itself; there is no database id to paste.
2. **Add the two secrets.** Workers & Pages > telaris > Settings > Variables and Secrets > Add, type **Secret**:
   - `SETUP_CODE`: a long phrase, at least 12 characters. You type it once, when you create the owner account.
   - `IP_SALT`: another long random phrase. It is used to hash visitor addresses, so they are never stored.
   Until `SETUP_CODE` exists, nobody can create the owner account (it fails closed).
3. **Create the tables.** Storage & Databases > D1 > `telaris_hub` > Console. Paste the whole of `schema.sql` and run it once,
   on the empty database. (From a computer you can use `npx wrangler login`, then `npm run db:remote`. Do one way or the other, not both.)
4. Open `https://<your-worker>.workers.dev/admin/`, create the owner account with the setup code, then click
   **Website > Load the site content so I can edit it**.

If a build fails with "D1 binding 'DB' references database ... which was not found", `wrangler.jsonc` still has a
`database_id` line with a made-up value. Delete that line (or put in the real id from the D1 page) and push again.

## Lock the admin away from the public (do this before you share the link)

The public site and the Hub are one Worker. Give the Hub its own hostname so the login form is not on the public address.

1. Add two custom domains to the Worker (Settings > Domains and routes): `yourdomain.com` (the website) and
   `hub.yourdomain.com` (the Hub).
2. Add a plain variable `ADMIN_HOST` = `hub.yourdomain.com` (Settings > Variables and Secrets, type Text). From then on
   `/admin` and `/api/admin` exist only on that hostname. Every other address, including the `workers.dev` one, answers 404.
3. Cloudflare Zero Trust > Access > Applications > Add > Self-hosted: hostname `hub.yourdomain.com`, policy: allow only
   your own email addresses. Visitors then have to pass Cloudflare's own login before they see the Hub's form.
4. Cloudflare dashboard > Security > WAF > Rate limiting rules: 10 requests per minute per address on
   `/api/admin/login` and on `/api/public/enquiry`.
5. Turn on two-step verification on your Cloudflare and GitHub accounts.

Team members: owner and admins add people in Hub > Security > Team. Everything people do is in Hub > Security > Activity.

## Good to know

- The public site shows built-in content until you press "Load the site content" in the Website tab. After that, what
  is in the database is what the site shows. Edits appear within about a minute.
- A Library image becomes public only while a service card or the hero uses it. Delete the card and the image is private again.
- The public site shows the first business created in the database. One business per deployment for now.
- Automatic posting to Facebook, Instagram and TikTok, insights, lead-finding agents and email sending are still to come.
