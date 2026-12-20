# Security notes (reviewed 2026-12-20)

Target: OWASP ASVS 5.0 Level 2. This is what was checked and what to keep doing. It is not a guarantee.

## Controls in place
- Owner account can only be created with a one-time `SETUP_CODE` secret; refuses (fails closed) if the secret is missing; creation is atomic.
- Passwords: PBKDF2-SHA256 at 100,000 rounds (the maximum Cloudflare Workers allows), 12+ characters, constant-time compare, same work for unknown emails.
- Login limits: per person+account (5), per account (15), per address (30) in 15 minutes. Every failure and block is written to the audit log.
- Sessions: 256-bit random token, stored hashed, `HttpOnly; Secure; SameSite=Strict`, `__Host-` prefix on https, 30 days, all other sessions ended on password change.
- Browser writes must carry an `Origin` matching the site (missing or foreign is refused). All data queries are bound to the session's workspace.
- Strict Content Security Policy on the public site (no inline script or style), HSTS, nosniff, no framing, locked-down Referrer and Permissions policies (`public/_headers`).
- Uploads: allowlisted types, first-bytes check, no SVG, random server-side names, served `nosniff` with a sandboxing CSP.
- Website editor: every field validated server-side; images limited to shipped posters or the owner's own image uploads; links must be https on the platform's own domain; the site renders all CMS text with `textContent`.
- Public form: same-origin only, honeypot, 5 per hour per visitor and 100 per day overall, only a hash of the visitor address is stored.
- Errors: generic message with a reference; details only in Cloudflare logs.
- Audit log of logins, content changes and deletions (Hub > Security).

## Not covered / residual risk
- No second factor. Add Cloudflare Access in front of `/admin*` and `/api/admin*` (see README).
- PBKDF2 is weaker than argon2id; the 12-character minimum and the login limits compensate. Use a long passphrase.
- Rate limits live in the database; a determined flood is better stopped by a Cloudflare WAF rule.
- Backups: D1 has Time Travel (30 days) on Cloudflare; the R2 bucket has no backup. Export posters you cannot recreate.
- Customer enquiries contain personal data. Delete them when handled. If it is ever exposed, the Data Protection Act 2021 requires telling the Commissioner within 24 hours.
- Not run: gitleaks, osv-scanner, semgrep, ZAP (not installed here). `npm audit`: 0 known vulnerabilities on 2026-12-20.

## Team accounts and activity record

- Roles: owner (created at setup, cannot be changed or disabled in the app), admin (adds and manages editors, reads activity), editor (calendar, library, leads, inbox, website only).
- Only the owner can add or change admins. Nobody can change their own role or disable themselves.
- New accounts get a temporary password and must set their own before anything else works. Disabling an account or resetting its password ends its sessions immediately.
- Disabled accounts get the same "wrong email or password" answer as a wrong password.
- The activity record logs sign-ins (failed, disabled), team changes, password changes, and edits to the website, calendar, leads, library and inbox. It shows a short reference instead of any address. The app has no route to edit or delete it. Someone with direct database access still could, so keep Cloudflare account access tight.

## Hostname lock, password-guessing limit, audit flooding (Dec 2026 review)

- `ADMIN_HOST` (optional variable): when set, the admin pages and the admin API answer only on that hostname. All other
  addresses, including `workers.dev`, return 404. This closes the "Cloudflare Access protects the custom domain but the
  workers.dev address is open" gap. Proven by `test/hostgate.mjs` (21 checks).
- Known limit of the lock: the static admin screen files (HTML and JavaScript, no data, no secrets) can still be fetched
  on the public hostname by an encoded path such as `/%61dmin/app.js`, because the static-file layer decodes it after
  routing. That copy cannot sign anyone in or call anything, since the login and every admin API call are refused there.
- Changing a password needs the current password. That check is now limited to 5 wrong tries per 15 minutes per account, and
  failures are recorded, so someone holding a stolen session cannot guess their way to a lock-out.
- Blocked-login events are written once per limit per 15 minutes, not once per request.
- Temporary passwords are generated from the browser's crypto source only.
- Residual: audit rows are kept forever (the database grows slowly; decide a retention period); anyone with direct
  database access can edit them; an attacker can lock a known account for 15 minutes by failing logins (Cloudflare Access
  removes this by hiding the form).
