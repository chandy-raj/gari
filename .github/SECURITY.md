# Security

Report security issues through [GitHub private vulnerability reporting](https://gari.book/security.html). Include a minimal synthetic reproduction, affected version and impact. Omit original URLs, session cookies, credentials, sync keys, private share links and user exports.

The current development branch receives fixes. Reviewers should verify authorization and encryption independently, check for cross-origin message leaks, and test malformed imports, credential-bearing URLs, clipboard disclosure and local transport boundaries. See [the threat model](../docs/THREAT_MODEL.md).
