# What I would change for production

- **Delivery:** replace the mock send nodes with a real email provider, with per-user notification preferences.
- **Time zones:** dates are compared in UTC. Store a time zone per neighbourhood.
- **Scale:** lists are capped (100 to 200 rows). Add pagination, and denormalise availability instead of checking loans per tool.
- **Abuse:** rate limit listing and request creation; let users report and block.
- **Durable dedupe:** n8n static data is not a database. Keep delivered event ids in one.
- **Audit log:** record admin actions (removals, trust changes).
- **Users:** sync from Clerk webhooks, so deleted accounts and email changes are handled. Require a verified email.
- **Privacy:** define retention for loans and events, and account deletion.
- **Operations:** error tracking (for example Sentry), alerts from the error workflow to a real channel, secret rotation with two valid keys, CI running tests and type check.
- **Geography:** one global board today. Real use needs neighbourhoods and membership, so strangers far away cannot see or request tools.
