---
"@xernerx/pulse-shared": patch
"@xernerx/pulse-ui": patch
"@xernerx/pulse-cloud": patch
"@xernerx/pulse-desktop": patch
---

Support connecting and embedding Xernerx Panel servers via public HTTPS domains (`normalizePanelUrl` defaults public hostnames to `https://` without `:4060`, `resolvePanelTarget` normalizes bare `panelPublicUrl`, Desktop propagates `panelPublicUrl` from Relay presence, Cloud `sync-shares` persists Panel domain & name updates, and `ServersView` allows editing a server's domain/name directly).
