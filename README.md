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

If `/admin/` shows "The database has no tables yet", step 3 has not been done. Run `schema.sql` in the D1 Console and reload.
If `/admin/` is blank and the browser console shows a 500 on `api/admin/state`, check the Worker's `DB` binding points at `telaris_hub`
and that the `SETUP_CODE` and `IP_SALT` secrets exist, then look in Workers > Observability > Logs for the reference shown.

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

## Today, Goals and the Assistant

- **Today** is the first screen after login. It shows which stage the business is at (setting up, finding first clients, growing) and up to six next steps, worked out by plain rules from the data in the Hub. No AI is involved, so it always works.
- **Goals** are set by owners and admins. Each goal has a date and small tasks. Editors can tick tasks off but not change goals. "Suggest tasks" asks the assistant for a breakdown; nothing is saved until you tick the ones you want and press Add.
- **Assistant** answers questions about your leads, posts, enquiries and goals. It uses the AI provider you set up (Groq or xAI) and can only use five fixed read-only lookups, always inside your own business. It cannot change anything, and visitor contact details are never sent to it.
  To switch it on, add a Worker secret named `GROQ_API_KEY` (from console.groq.com). Optionally add `GROQ_MODEL` to pick the model (the default is `openai/gpt-oss-120b`; pick one that supports tool use from the Groq models page). An xAI key also works: add `XAI_API_KEY` and optionally `XAI_MODEL` (default `grok-4`). If both keys are set, Groq is used. Without a key the Assistant page says it is switched off.
- **Write with AI** is in each post: *Suggest headlines* gives five options, *Write this caption* drafts a caption for the tab you are on (Facebook and Instagram, LinkedIn or TikTok). It uses the same key. Only the text in that post's form is sent, never leads or contact details. Nothing is saved until you click a suggestion, and everyone who can edit posts can use it (20 requests per 15 minutes each). Always read the result before posting.
  What it reads is sent to xAI to produce an answer. Keep that in mind before putting private notes in leads. Each person can ask 30 questions per 15 minutes.
- To test the assistant locally without a real key: `npx wrangler dev --port 8787 --local --var GROQ_API_KEY:test-groq-key-1234 --var GROQ_BASE_URL:http://127.0.0.1:8799`, then `npm test`. The tests start their own fake provider.

## Appearance

The Appearance button (the palette icon in the top bar) opens the look settings. They apply at once and are saved in that browser only, so a phone and a laptop can look different and nothing is stored on the server.

- **Theme:** Dusk (the default), Graphite, Forest, Daylight, Paper, or Match my device (light or dark with the device).
- **Accent colour:** eight presets or any colour you pick. If a colour would make button text hard to read, it is darkened a little automatically.
- **Page width:** Contained, Wide (default) or Edge to edge.
- **Spacing:** Comfortable or Compact.

To add a palette, add one `[data-pal=name]` block to `public/admin/style.css` (copy an existing one, it must define the same variables) and one line to `PALETTES` in `public/admin/theme.js`. `npm test` checks that every palette defines the full set.

## Projects: working on client work together

The **Projects** tab is for work you do with other people.

- The owner or an admin creates a project (a client, a short brief, a due date) and chooses who is in it.
- Everyone in a project can add **requests** (the pieces of work), assign them to people in the project, move them from To do to In progress, Blocked or Done, and comment.
- An editor only sees the projects they are in. A project they are not in answers "not found", the same as if it did not exist.
- The person who made a request, and whoever it is assigned to, can edit all of it. Anyone else in the project can change its status, comment, or take it when nobody has it.
- Removing someone from a project hands their open requests back to nobody, so nothing stays assigned to a person who cannot see it.
- **Today** starts with "Work on this next": your own open request (in progress first, then the soonest due), plus a nudge to pick up an unassigned request or follow up on a blocked one.
- Each project page has a timeline. Every bar runs from when a request was made to when it is due or finished, with today in the middle.
- Adding people, removing people and every change to a project, request or comment is in the Security audit trail. The text of a comment is never copied there.

If you update an existing deployment, run `migrations/0006_projects.sql` once in the D1 console (Storage and databases, D1, telaris_hub, Console). New databases get it from `schema.sql`.

## Forgot a password

- **Team member:** the owner or an admin opens Security > Team, picks the person and sets a temporary password. They must change it on first login.
- **The owner (or anyone, when nobody can log in):** on the login page press **Forgot password?**, enter the account email, a new password and the `SETUP_CODE`.
  Only someone who can read the Worker secrets knows that code, so it is the developer-side key. It signs that account out everywhere,
  re-enables it if it was disabled, and writes `password.recovered` to the audit trail. Five wrong tries lock the page for 15 minutes.
- Keep `SETUP_CODE` private. Anyone who has it can reset any account. To rotate it, set a new `SETUP_CODE` secret in Cloudflare.
- No email is sent, so there is no link that could be intercepted.

## Good to know

- The public site shows built-in content until you press "Load the site content" in the Website tab. After that, what
  is in the database is what the site shows. Edits appear within about a minute.
- A Library image becomes public only while a service card or the hero uses it. Delete the card and the image is private again.
- The public site shows the first business created in the database. One business per deployment for now.
- The content calendar covers Facebook, LinkedIn, TikTok and Instagram, with a separate caption for each channel. Facebook is the main channel; LinkedIn and TikTok are side channels. It records where each post goes and what to say, and posting is still done by hand.
- Automatic posting to Facebook, LinkedIn, Instagram and TikTok, insights, lead-finding agents and email sending are still to come.
