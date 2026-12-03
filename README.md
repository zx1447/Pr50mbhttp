# Pr50mbhttp

Paper server build with a Java single-port multiplexer on the Pterodactyl allocated port (`SERVER_PORT`).

- Minecraft Java clients connecting to the allocated address are forwarded to Minecraft on a loopback internal port.
- Browsers opening `http://<allocated-ip>:<allocated-port>/` are forwarded to the bundled Node `index.js` panel on another loopback internal port.
- WebSocket upgrades and TLS ClientHello messages are forwarded to the Node proxy entry port when it is running.

Notes:

- Cloudflare tunnel startup is disabled by default.
- Node startup delay defaults to 0 seconds after Minecraft has started.
- Download `server.jar` from the `latest` release.
