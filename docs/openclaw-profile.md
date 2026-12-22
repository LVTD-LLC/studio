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

## Pull mode (preferred for hosted Gateways)

Studio reads the private adapter only while rendering an authenticated user's
agent list. It joins on existing key UUIDs, never names. Unmatched profiles keep
the historical report UI, and current failures are not labelled as online.
Refresh by reloading Agents. Adapter responses are cached for 60 seconds,
not polled in the background. No Studio API key is needed by the adapter.

* Provision one device per Gateway. Run scripts/openclaw/enroll.cjs inside
  the intended runtime on Node 24, **redirect stdout to a private file**
  (umask 077; no logs or shell arguments). It uses the runtime secret only
  on loopback and requests exactly operator.read. Check the pairing and its
  scopes with the operator before deployment. Never paste device material
  into Studio. Revoke the device when retiring a connection; revoking a
  Studio API key stops the profile join but does not revoke the paired device.
* Run server.cjs with gateway.cjs and inventory.cjs as a non-root service without a Docker
  socket, public ingress or Gateway admin environment. Mount /run/studio
  read-only: devices.json (array of {entry,host,device}, where entry is the
  Studio key UUID, host a verified TLS Gateway hostname and device the
  enrollment JSON); access (random 32 bytes as hex); server.key and
  server.crt (private CA, IP/DNS SAN matching adapter URL). Set PUBLIC_MODELS (or mount a models file)
  to a comma-separated allowlist of public IDs. Restart after config changes.
* Expose TLS port 8443 only over a private network. Configure Studio's
  STUDIO_OPENCLAW secret as three comma-separated values: full HTTPS
  /v1/health URL, access hex, CA certificate as hex DER. Rotate before
  certificate expiry. No redirects, ambient proxies or public trust roots.
* Only the handshake, config.get and cron.list are used. Read permission
  is broad: the adapter is trusted; a device credential could read other
  private diagnostics. Do not log raw frames. GET returns only numeric counts, uptime,
  checked time, validated release and approved model IDs leave the adapter.
  Pending means no recognized last result; overdue means more than 15
  minutes late and not running, and can overlap other counts. Disabled jobs
  are excluded from health totals. Incomplete pages fail closed rather than show false totals.

## Cron discovery

Deploy the three adapter files together before upgrading Studio. Existing GET
clients still receive health only. Authenticated POST to the same endpoint adds
inventory for the signed-in owner's key IDs. Studio supplies project IDs, names,
domains and GitHub repo labels from its database. The adapter compares titles
only, using whole tokens, compact aliases and uppercase project initials.
It returns matching IDs, UUIDs, screened job names, schedule, times and
status. Treat job names as visible to Studio. Use non-sensitive titles only.
The adapter substitutes a keyword label for suspicious or missing names and
suppresses names copied from the beginning of a prompt. Screening is not a
guarantee. Never use prompts, commands, delivery targets or logs as titles.
Treat matches as hints, not authorization. Keep the adapter private: the
credential can test candidate labels against job titles.

Open Agents → Cron inventory, a profile, or Project → Crons to refresh.
The 60-second cache is shared, but matching is per request. A single match
links automatically, multiple matches need review. Selecting a project or
Unassigned pins that decision across refreshes; Automatic clears it. Jobs
missing from a complete response stay inactive for 30 days. An unavailable
Gateway or incomplete page retains the last observation. Revoking a key
cascades to its inventory and choices. Manual entries are separate; don't
delete or merge them by title alone. No agent writes or background tasks.

### Loopback-only Gateways

For same-host agents use {entry,local:true} instead of host and device.
Run one Node 24 local.cjs worker per agent sharing only that Gateway's
network namespace. Mount its enrolled read device at /run/device.json
read-only and a dedicated private directory at /run/out writable, visible
to the adapter as /run/studio/<entry> read-only. Use the same non-root UID,
0700 directories, no capabilities, no Docker socket, and PUBLIC_MODELS.
Only the adapter and the matching worker may access the socket; the socket
transports intermediate job metadata before display filtering. Keep local.cjs
beside gateway.cjs in both images. Replace the worker on Gateway container
replacement; never run two workers against the same directory.

## Inspect a job

Select a job name for its schedule, project, status and a live configuration
lookup. This is a separate, uncached browser action: Studio checks the signed-in
owner's key before posting {entry,job} UUIDs to the private adapter. Deploy
server.cjs, gateway.cjs and local.cjs together, including the loopback workers.
Health-only bridges still show the inventory but cannot supply live details.
No new Gateway permissions, cron writes, or run logs are involved.

The adapter now has access to return one prompt. Treat the adapter credential
and signed-in account as sensitive. Only use with jobs whose instructions the
account owner may read. Common credential patterns suppress the entire prompt;
this is best-effort, not a secret detector. Never embed credentials in jobs.
Only agent messages and system event text are displayed (32,000 character
limit); commands, delivery targets, raw errors and output are excluded.
The model is a recognized job override or Gateway default, not execution history.
