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
* Run server.cjs with gateway.cjs as a non-root service without a Docker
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
  private diagnostics. Do not log raw frames. Only numeric counts, uptime,
  checked time, validated release and approved model IDs leave the adapter.
  Pending means no recognized last result; overdue means more than 15
  minutes late and not running, and can overlap other counts. Disabled jobs
  are excluded. Incomplete pages fail closed rather than show false totals.
