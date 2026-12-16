# OpenClaw profile snapshot

For single-agent installations with a Studio profile and its own existing
STUDIO_API_KEY, run `node scripts/openclaw-profile.cjs` locally. Schedule as
a native command job (no delivery, hourly). Pin the reviewed script or check
its digest before running; never fetch code at runtime. Never put secrets in job
arguments. The existing Studio key grants project access; do not copy it to a
separate service. Confirm the key's own profile with the agents action first.

The collector reads the installed CLI release and agents.defaults.model.primary,
not a session override, fallback, or a live Gateway health check. Only stable
date releases and provider/model identifiers are supported. Use only if these
identifiers are safe for the Studio account to see. No Gateway access is granted.
The destination is fixed to LVTD Studio; other operators must review and change
it before installation. Replies never control local behavior. Failure leaves
the previous report timestamp visible. Disable the command to stop updates.
The snapshot is self-reported, not an attestation; revoking the agent key
deletes its profile and snapshot.
