---
"@hogsend/attribution": minor
"@hogsend/cli": minor
"@hogsend/client": minor
"@hogsend/core": minor
"@hogsend/db": minor
"@hogsend/email": minor
"@hogsend/engine": minor
"@hogsend/js": minor
"@hogsend/mcp": minor
"@hogsend/plugin-apollo": minor
"@hogsend/plugin-discord": minor
"@hogsend/plugin-hogsend": minor
"@hogsend/plugin-meta-capi": minor
"@hogsend/plugin-posthog": minor
"@hogsend/plugin-postmark": minor
"@hogsend/plugin-resend": minor
"@hogsend/plugin-telegram": minor
"@hogsend/plugin-twilio": minor
"@hogsend/react": minor
"@hogsend/sms": minor
"@hogsend/studio": minor
"@hogsend/testing": minor
"@hogsend/video": minor
"hogsend": minor
---

Add lock-free warm contact resolution (cutting warm ingest from 10 to ≤7 statements with zero advisory locks), run independent post-store ingest hooks concurrently via `Promise.allSettled`, and implement `ResolvePolicy.allowMerge: "never-identified-pair"` (#629) to prevent shared-browser contact merges on token-proven browser identify/event routes.
