# Private editor image

This image runs only the hosted editor entrypoint. The editor listens on port 8080 inside the container; do not publish that port directly to the Internet. It contains no tenant data or credentials. Build from the `editor` directory:

```sh
docker build --platform linux/amd64 -f deployment/Dockerfile -t video-studio-editor:local .
```

The Node image is digest-pinned and the editor dependencies are installed from the frozen lockfile. Saved revisions live on the board. A board that enables MP4 export renders the current saved revision in its private editor container. Download the file before closing the session; render results and unsaved work do not survive a restart.

The private `video-editor-runtime` Worker routes trusted placements to a
workspace-specific container. Containers have no general Internet access;
their outbound relay permits only the board's session, revision and blob
operations at the trusted placement origin. The Worker has no public domain,
Workers subdomain or preview URL. Sessions and board bearer tokens remain
server-side; the board embeds the editor through its existing hostname.

Local tests do not qualify Cloudflare interception or live deployment. A
deployment requires a separately authorized release and a digest-pinned
container image. Do not publish the container port directly.

Cloudflare references: [direct Container API](https://developers.cloudflare.com/containers/api/durable-object-container/), [Containers get started](https://developers.cloudflare.com/containers/get-started/), and [cf programmatic configuration](https://developers.cloudflare.com/cf/projects/cloudflare-config/).
