# Local Auth runtime — PR A

This profile runs only MongoDB (one-node replica set), Auth, Kong and the existing
web app. It follows the Auth routes on main at `f892dff`. It is a local developer
runtime; login, session restore, signup and MFA browser journeys belong to PR B/C.

Run commands from the repository root with Node.js, Docker Engine/Compose and
OpenSSL installed:

```sh
node infrastructure/local-auth/local-auth.mjs init
node infrastructure/local-auth/local-auth.mjs check
node infrastructure/local-auth/local-auth.mjs build
node infrastructure/local-auth/local-auth.mjs up
node infrastructure/local-auth/local-auth.mjs smoke
node infrastructure/local-auth/local-auth.mjs status
node infrastructure/local-auth/local-auth.mjs down
```

`build` builds **auth-service, kong, web in that order**, one at a time, stopping
on the first failure. A single service can be rebuilt with `build auth-service`,
`build kong` or `build web`. `up` never builds or pulls an application image.
Do not use an all-service parallel build or `up --build` on this profile.

Initialization generates a unique Compose project, database credentials, JWT and
MFA keys, and local TLS material under the already ignored `.test-data/local-auth/`.
The host directory is private (`0700`), and the environment file is `0600`.
Initialization refuses to replace existing credentials. Do not print Compose's
resolved configuration, commit this directory or copy these values into a Vite
environment file. Build logs and command evidence stay in this ignored directory;
each attempt gets a timestamp so retries retain earlier failure evidence.
Proxy logs contain only HTTP method, status and duration. Request-bearing Nginx
and Kong error logs are discarded in this local profile. The runtime evidence
exporter accepts only those fixed counters and drops all other container output;
it does not copy arbitrary error messages, paths, queries, headers or bodies.
The read-only leaf-key mount is `0644` for the non-root Kong process; the enclosing
host directory remains `0700`, and the CA signing key remains `0600` and unmounted.
`check` compares local Auth routes with the checked-out production declaration and
rejects drift. `up` pulls only the pinned Mongo image if it is missing.

Only `https://localhost:3043` is published, bound to IPv4 loopback. Auth, MongoDB
and Kong have no host ports. Auth uses production cookie settings, trusts only
the Kong peer `/32`, and keeps registration disabled. Separate internal edge and
database networks exclude the unrelated platform services. The browser uses
same-origin `/api`; the web proxy verifies Kong's certificate with the local CA.
Only web also joins a host-facing bridge: Docker cannot publish a port from a
container attached exclusively to internal networks. The port remains loopback-only.

The local CA is not installed in the OS/browser automatically. For a host probe,
use the CA file printed by `init` with `curl --cacert <ca-file>`; `smoke` loads it
directly and verifies both TLS chains. A browser will require explicit trust of
this local CA. Do not bypass certificate verification. The generated server
certificate lasts seven days; if it expires, keep the old runtime directory and
credentials until a deliberate replacement is prepared.

Smoke covers the served FE, anonymous `/me` and `/csrf`, the disabled-registration
response without a cookie, and rejection of unsupported methods and internal
routes. It sends no successful login/signup/MFA request and prints no response
bodies, credentials, tokens or cookies. It cannot prove a complete browser login.

`down` stops/removes only the generated project's containers and networks. It
retains its Mongo volume, credentials, certificates, images and logs. There is no
volume-destruction command, global prune or cleanup of another project. If startup
fails, use `status`, inspect the sanitized command evidence and run `down` before
retrying. Never delete credentials while their Mongo volume is retained.
`status` and `down` read only the generated project identity, independently of
startup secrets, Origin/port/trust values, certificate validity and Compose
interpolation. Before shutdown, container labels must match this worktree and
profile; network labels must match this project's known networks. A foreign or
ambiguous identity stops recovery before any removal. Build, startup and smoke
continue to require the full valid configuration.
Recovery handles `paused` containers by unpausing before stop, removes stable
`created`/`exited`/`dead` containers directly, and stops `running`/`restarting`
containers before removal. It refuses a `removing` container and asks the operator
to retry after Docker finishes the concurrent removal, so it never reports partial
cleanup as success.

Run the committed helper regressions without Docker:

```sh
node --test --test-concurrency=1 infrastructure/local-auth/test/*.test.mjs
```

Set `LOCAL_AUTH_TEST_WEB_IMAGE` to the already built FE image to also exercise the
mounted HTTPS template against connection, CA and hostname failures, plus recovery
with invalid startup configuration and unrelated Docker resources. Without that
variable, Docker regressions are explicitly skipped. Tests build no images and
use no live account. Only disposable fixtures created by each test are removed;
the generated profile's Mongo volume and credentials are never test cleanup targets.
