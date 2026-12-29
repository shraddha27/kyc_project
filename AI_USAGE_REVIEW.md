# AI Usage Review

I used GitHub Copilot through VS Code and the Copilot SDK as a coding assistant. It helped accelerate scaffolding, identify likely edge cases, and review error paths. I remained responsible for selecting the architecture, checking behavior, and validating the final implementation.

Key prompts included requests to design an idempotent webhook; verify HMAC over raw request bytes;  review retry and crash scenarios; and add integration tests. I also asked for a Docker Compose setup and documentation matching the implemented code.

AI was useful for identifying that parsed JSON must not replace the original bytes during signature verification. It also explained the value of combining Redis's atomic `SET NX` behavior with PostgreSQL's unique `event_id` constraint.

I corrected several issues before accepting the output. I confirmed that the supplied schema did not have a dedicated investor relationship on `WebhookEvent`, so the latest event is queried through the JSON payload rather than inventing a schema change.

I also reviewed AI-generated documentation rather than treating it as automatically accurate. The architecture note was rewritten to describe only the current. Test mocks were checked against actual route behavior, and the build and test suite were run after changes.

AI output is not a substitute for validation. Remaining responsibilities include confirming provider signing conventions, testing against real Redis and PostgreSQL, and reviewing security and operational behavior. I used AI to support implementation and review, but I made and verified the final decisions.
