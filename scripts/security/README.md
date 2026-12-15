# Security and bug-hunt scripts

Manual checks for a disposable production-mode server or a deployed instance. They are not part of CI.

| Script      | Purpose                                                                                                                                                                                                                        | Usage                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `probe.mjs` | 44 HTTP hardening checks: headers, TRACE/TRACK, path traversal, SQL injection, XSS input, invalid and oversized JSON, foreign `Origin`, CSRF, production test hooks, `__Host-` cookie flags, rate limiting, stack traces, CORS | `node scripts/security/probe.mjs <baseUrl> <expectedOrigin>`                                                      |
| `crawl.mjs` | Crawls up to 120 routes as anonymous, learner, admin and mobile personas and reports 404 links, console errors, failed requests and unnamed controls                                                                           | `CRAWL_BASE=http://localhost:3100 CRAWL_ADMIN_EMAIL=... CRAWL_ADMIN_PASSWORD=... node scripts/security/crawl.mjs` |

Run `probe.mjs` against a production-mode server (`NODE_ENV=production`, test hooks disabled) and pass its public origin as the second argument. The probe creates accounts and triggers login lockouts, so only use it against disposable databases or a staging instance.
