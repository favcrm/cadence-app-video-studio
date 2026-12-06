# Demo editor image

This image runs only the hosted editor entrypoint. The editor listens on port 8080 inside the container; do not publish that port directly to the Internet. It contains no tenant data or credentials. Build from the `editor` directory:

```sh
docker build --platform linux/amd64 -f deployment/Dockerfile -t video-studio-editor:local .
```

The Node image is digest-pinned and the editor dependencies are installed from the frozen lockfile. The container filesystem is ephemeral: editor sessions and unsaved work disappear on restart; saved revisions live on the board. Export is unavailable.

The isolated image tests cover save and restore, conflicting revisions,
revocation, secure cookies, unsafe manifests, and the fixed Demo relay.
They do not qualify Cloudflare interception or live Demo. To repeat the
container test suite offline from `editor`:

```sh
docker run --rm --network none \
  --mount type=bind,src="$PWD/hosted.test.mjs",dst=/opt/video-studio/hosted.test.mjs,readonly \
  video-studio-editor:local node --test hosted.test.mjs
```

## Demo-only service release

The edge Worker uses one Durable Object container with `enableInternet: false`.
Its only egress is the fixed `video-editor-board.internal` relay to the Demo
board's private editor API. It accepts browser traffic only at
`https://video-editor-demo.agenticos.hk`; no Workers or preview subdomains.

After the reviewed app commit reaches `main`, the operator runs
`deploy-editor-demo.yml` behind the repository's `production` environment.
It builds and qualifies the image from that exact commit and dry-runs the
pinned Cloudflare deployment toolchain. `execute=true` additionally needs
`CLOUDFLARE_API_TOKEN` (Demo service Worker, its route and container registry)
and a 64-character lowercase hex `EDITOR_SERVICE_SECRET` in that environment.
The secret must match `DEMO_VIDEO_EDITOR_SERVICE_TOKEN` in the platform's
protected tenant release environment. The workflow pushes the tested image
and deploys its registry digest, not a mutable image tag. Do not publish
the container port directly or put the secret in the build context.

Before enabling the Demo board connection, inspect the Workflow result and
verify the editor origin serves the intended build. Apply the existing Demo
Worker and isolated board UI release gates, and install Video Studio 0.5.0
only in Demo. Browser acceptance is an owner-authorized synthetic project
opened from Projects, saved and reopened in a new session. Prove other
tenants remain unbound; do not treat the synthetic/local tests as live QA.

Cloudflare references: [direct Container API](https://developers.cloudflare.com/containers/api/durable-object-container/), [Containers get started](https://developers.cloudflare.com/containers/get-started/), and [cf programmatic configuration](https://developers.cloudflare.com/cf/projects/cloudflare-config/).
