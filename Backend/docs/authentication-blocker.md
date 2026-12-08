# Authentication and business onboarding

The backend uses PostgreSQL-backed Express sessions and verifies active
business membership on every protected API request. Registration creates a new
business and its owner membership in one database transaction; it never
attaches a registering user to an existing business.

Existing business records have no verified owners because the previous schema
had no user or membership data. They remain inaccessible until an administrator
verifies ownership and creates the corresponding membership through a trusted
operational process. There is no public membership-management endpoint.

The business API fails closed with `503 AUTHENTICATION_NOT_CONFIGURED` when the
PostgreSQL session store or a valid session secret is unavailable. Health
routes remain public. Production requires `SESSION_SECRET` with at least 32
bytes; no secret is committed. Local development uses a process-random secret
when the variable is blank, which invalidates sessions on restart.

The browser uses an HttpOnly, SameSite=Lax session cookie and a CSRF token held
in memory. Frontend and API must be served from compatible same-site origins;
production cookies are Secure. Never trust a client-supplied business ID unless
the current authenticated user has an active membership for it.
