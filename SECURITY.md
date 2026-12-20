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
