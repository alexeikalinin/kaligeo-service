<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Release labels and rollback

Every subsequent push and deployment must identify the GEO update readiness as
`GEO update: N/40 — P%` in the commit message, release tag, and deployment metadata.
Read the current readiness from `docs/quality/release-state.json`; update it only
when roadmap acceptance criteria have actually been completed. The current local readiness label is `GEO update: 33/40 — 83%`.
The last published release remains `GEO update: 23/40 — 57%`.
Preserve `backup/geo-before-update-2026-11-21` as the immutable rollback reference.
Never move or delete backup tags, force-push release history, or reset shared main
to perform rollback. Record web and worker deployment versions separately.
