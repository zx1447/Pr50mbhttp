# Pr50mbhttp (libnode branch)

Experimental branch: `index.js` runs with an embedded Node.js runtime (libnode through Javet) inside the Minecraft Java process, so there is no long-running separate Node/index process.

- The Java single-port multiplexer from `main` is kept: Minecraft clients and the HTTP panel share the allocated Pterodactyl port.
- Node.js is still downloaded during deployment for `npm install`; after deployment the panel itself runs embedded in Java.
- A native crash in the embedded runtime or a native module can crash Minecraft too.
- Cloudflare tunnel startup is disabled by default.
