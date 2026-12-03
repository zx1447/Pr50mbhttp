# Pr50mbhttp

Paper server build where Minecraft listens only on a loopback internal port and the bundled Node `index.js` panel listens on the Pterodactyl allocated port (`SERVER_PORT`).

After the Minecraft server finishes starting, open:

```text
http://<allocated-ip>:<allocated-port>/
```

Notes:

- Minecraft itself is not reachable through the allocated address in this build.
- Cloudflare tunnel startup is disabled by default.
- Node startup delay defaults to 0 seconds after Minecraft has started.
- Download `server.jar` from the `latest` release.
