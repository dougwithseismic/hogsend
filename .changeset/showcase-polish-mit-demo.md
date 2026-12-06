---
"@hogsend/engine": minor
"@hogsend/studio": minor
"@hogsend/testing": minor
"@hogsend/client": minor
"@hogsend/react": minor
---

- Relicensed the repository, `@hogsend/studio`, and `@hogsend/testing` from ELv2 to MIT.
- Modularized `@hogsend/engine` (`lib/contacts/` identity resolution/merge pipeline, `container/` subsystem builders, and shared `IdRegistry<T>` base class).
- Added optional Redis fallback (`isRedisConfigured()`, `createInMemorySecondaryStorage()`) and single-process embedded worker mode (`HOGSEND_EMBEDDED_WORKER=true`).
- Added zero-backend interactive Forgeline Studio demo mode (`VITE_HOGSEND_DEMO=true` / `build:demo`) and fixed Studio documentation links.
- Added unit test suites for `@hogsend/client`, `@hogsend/react`, and `@hogsend/studio`.
