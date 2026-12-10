# Changelog

All user-visible changes to Hogsend, newest first.

## 2026-12-10

### Cross-site identity & universal stream tagging in `@hogsend/js` (PRD 19) · New
- Share anonymous and identified sessions across subdomains (`*.yourdomain.com`) with first-party cookie storage (`cookieDomain` / `data-cookie-domain`).
- Stitch visitors seamlessly across sibling root domains (`siteA.com` → `siteB.com`) with opt-in cross-domain link decoration (`crossDomain` / `data-cross-domain`), automatically stripping `?hs_aid=` on arrival and never overwriting an already-identified user.
- Tag events with a specific Stream right from the drop-in `<script src="/hogsend.js" data-stream="...">` tag or `createHogsend({ stream })`.
- Try it: Studio → Streams → Snippet, or `createHogsend({ cookieDomain, crossDomain, stream })`.

## 2026-12-07

### Connect multiple apps into one portfolio with Streams (PRD 18) · New
- Connect 5–20+ web apps, sites, mobile apps, or backend services as first-class Streams, all flowing into one unified People & Groups graph.
- Monitor every connected platform side by side from the new Streams Portfolio view with 24-hour/7-day event counts, active people counts, and live heartbeat indicators.
- Switch between "All streams" and any individual app from the sidebar Stream Switcher to filter Overview, Events, Contacts, and Groups instantly, with colour-coded stream badges on Events and Contact timelines.
- Mint origin-locked browser keys (`pk_`) or server keys (`hsk_`) per stream and copy the ready-to-paste HTML or `@hogsend/js` install snippet in one click.
- Try it: Studio → Streams (`/streams`) or the Stream Switcher in the sidebar.
