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
Tests (fresh database, dev server running): `npm test`.

## Put it online with Cloudflare

1. `npx wrangler login`
2. `npx wrangler d1 create telaris_hub`, then paste the `database_id` it prints into `wrangler.jsonc`
3. `npx wrangler r2 bucket create telaris-hub-media`
4. `npx wrangler secret put SETUP_CODE`  (make up a long phrase, at least 12 characters; you type it once at first login)
5. `npx wrangler secret put IP_SALT`  (another long random phrase; used to hash visitor addresses)
6. `npm run db:remote`
7. `npm run deploy`
8. Open `https://<your-worker>.workers.dev/admin/`, create the owner account with the setup code, then click **Website > Load the site content so I can edit it**.

Deploying from GitHub instead: push this folder to a private GitHub repo, then in the Cloudflare dashboard go to
Workers & Pages > Create > Import a repository. Deploy command: `npx wrangler deploy`. Do steps 2 to 6 once from your
computer first (the database, bucket and secrets live in Cloudflare, not in GitHub). Never commit `.dev.vars`.

Then, same day:
- Add your own domain (Workers > your worker > Settings > Domains and routes).
- Strongly recommended second lock: Cloudflare Zero Trust > Access > add a self-hosted application for
  `yourdomain.com/admin*` and `yourdomain.com/api/admin*` with a policy that allows only your email. Anyone then needs
  your email login before they can even see the Hub's login page.
- Cloudflare dashboard > Security > WAF > Rate limiting rules: 10 requests per minute per address on `/api/admin/login`
  and on `/api/public/enquiry` (the app has its own limits too; this stops floods earlier).
- Turn on two-step verification on your Cloudflare and GitHub accounts.

## Good to know

- The public site shows built-in content until you press "Load the site content" in the Website tab. After that, what
  is in the database is what the site shows. Edits appear within about a minute.
- A Library image becomes public only while a service card or the hero uses it. Delete the card and the image is private again.
- The public site shows the first business created in the database. One business per deployment for now.
- Automatic posting to Facebook, Instagram and TikTok, insights, lead-finding agents and email sending are still to come.
