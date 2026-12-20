# Security audit: candidate findings for telaris-hub

Generated 2026-12-20 by sec_audit.py v1.0 (rule data dated 2026-12-16). Files scanned: 25. Shown: 3 findings at confidence >= 0.50 (18 lower-confidence hidden).

These are CANDIDATES from pattern and one-file data-flow checks. Triage each one by reading the code (references/audit-triage.md): confirm, dismiss with a reason, or ask. Do not report a candidate as a finding until its source-to-sink path is shown.

| Critical | High | Medium | Low |
|---|---|---|---|
| 0 | 1 | 2 | 0 |

### [High] Hard-coded credential  (confidence 0.70)
- Where: `public/admin/app.js:63`   rule: `CRED-HARDCODED`   CWE-798   fingerprint: `d02c0f984b54`
- Code: `f.password.autocomplete = needsSetup ? "new-password" : "current-password";`
- Why: A credential is written in source. Anyone with the code (or a leaked repo) has it.
- Fix: references/fix-playbook.md#secrets

### [Medium] No lockfile next to package.json  (confidence 0.80)
- Where: `package.json:1`   rule: `DEP-NOLOCK`   CWE-1104   fingerprint: `a8f20cda77ae`
- Code: `package.json without lockfile`
- Why: Without a lockfile installs are not reproducible and a poisoned new release is pulled automatically.
- Fix: references/fix-playbook.md#supply-chain

### [Medium] Possible hard-coded secret (high-entropy value)  (confidence 0.55)
- Where: `public/admin/app.js:63`   rule: `SECRET-GENERIC`   CWE-798   fingerprint: `d3636bb7ede8`
- Code: `f.password.autocomplete = needsSetup ? "new-password" : "curr...[16 chars]";`
- Why: A high-entropy value is assigned to a secret-like name. (value masked)
- Fix: references/fix-playbook.md#secrets

## Tools to run next (this script ran none of them)

| Check | Command | Installed here |
|---|---|---|
| secret scan (full git history) | `install gitleaks, then: gitleaks detect --redact` | no |
| multi-ecosystem advisory scan | `osv-scanner scan source -r .` | no |
| SAST (deeper data-flow rules) | `semgrep scan --config <path-to-cloned-semgrep-rules> --error   (or opengrep)` | no |
| web scan of YOUR staging site only | `OWASP ZAP baseline against the staging URL` | no |

## Not covered by this script

- Authorisation logic (can user A reach user B's record, role and tenant checks): needs the inventory plus manual review and role x endpoint tests.
- Business-logic flaws (payment flows, coupon abuse, race conditions, workflow bypass).
- Cross-file data flow beyond one file (a tainted value passed through functions or classes).
- Dependency vulnerabilities and git history secrets: run the external tools listed below.
- Infrastructure outside the repo: hosting panel settings, DNS, cloud IAM, firewall, backups, MFA on accounts.
- Runtime behaviour: nothing was executed. Exploit paths must be confirmed by reading the code and by tests.

Baseline: 2 new, 2 resolved, 1 unchanged
