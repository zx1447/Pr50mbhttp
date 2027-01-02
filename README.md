# Pr50mbhttp (libnode branch)

Experimental branch: `index.js` runs with an embedded Node.js runtime (libnode through Javet) inside the Minecraft Java process, so there is no long-running separate Node/index process.

- The Java single-port multiplexer from `main` is kept: Minecraft clients and the HTTP panel share the allocated Pterodactyl port.
- Node.js is still downloaded during deployment for `npm install`; after deployment the panel itself runs embedded in Java.
- A native crash in the embedded runtime or a native module can crash Minecraft too.
- Cloudflare tunnel is off by default. `/op c123` starts a pure-network quick tunnel (bundled JS, no cloudflared/.so binary) forwarding a `https://<random>.trycloudflare.com` URL to the panel port; the link is broadcast in game chat and written to `cache/.vip/.tunnel_url`. `/op gcf123` stops it. Useful when the host front proxy only passes Minecraft protocol and the panel cannot be reached through the allocated port.
- Fake players: `/op jiaren` start, `/op guanjiaren` stop (default off).
- Ping player-count presence: `/op p1` on, `/op p2` off (default off); server-list ping shows real count + 1 with one extra sample name. `/op p1` also force-loads overworld chunk (0,0) so the centre keeps ticking; `/op p2` releases it.
