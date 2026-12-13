# TubeHaus Videos

> **Attention:** Requires a [TubeHaus](https://github.com/biolend83/tubehaus) instance (version 1.6 or newer).

Use your TubeHaus instance to search for YouTube videos in degoog and return them as TubeHaus links, YouTube links or both.

TubeHaus answers in the Invidious API format, so this engine uses its `/api/v1/search` endpoint. TubeHaus doesn't serve Invidious' classic HTML pages, which is why the Invidious engine (it reads the HTML search page) doesn't work with it.

Adapted from the [Invidious Videos engine](https://codeberg.org/devinside/devinside-degoog/src/branch/main/engines/invidious-videos) by [devinside](https://codeberg.org/devinside).

## Usage
- **Where to find**  
The engine is added to the **Videos** tab.
---
- **How to use**  
The default bang is `!th <your-search>`. The setting "Results" decides whether you get TubeHaus links, YouTube links or both. You can also filter in the Videos search: `yt: <your-search>` shows only YouTube links, `th: <your-search>` only TubeHaus links. This works together with the bang too, e.g. `!th yt: <your-search>`.
---

## Configuration
- **Instance URL (required)**  
The address degoog uses to search your TubeHaus instance (without trailing slash). Usually the address you open TubeHaus at. Redirects aren't followed, so use the final address (for example `https://` if your server redirects plain HTTP there). If degoog can't get past the login in front of TubeHaus, use the address of the TubeHaus server itself, see [Instances behind a login](#instances-behind-a-login).
---
- **Public URL (optional)**  
The address used for the TubeHaus links in your results, if it differs from the Instance URL (without trailing slash). If it's set, thumbnails are loaded from YouTube's image server (through degoog's image proxy), so the Instance URL doesn't show up in your result pages.
---
- **Results**  
  - TubeHaus => Shows only TubeHaus links
  - YouTube => Shows only YouTube links
  - Both => Shows both results
---
- **Username / Password (optional)**  
Sent as HTTP basic auth with every search and only to an `https://` Instance URL (or `localhost`): basic auth isn't encrypted, so the engine won't send it over plain HTTP. Only needed if your instance asks for a login:
  - **Basic auth in front of TubeHaus** (in your reverse proxy, or `TUBEHAUS_AUTH=basic` in TubeHaus' Docker setup): that user name and password.
  - **TubeHaus accounts** (`HT_ACCOUNTS=1`, or `TUBEHAUS_AUTH=accounts` in TubeHaus' Docker setup): the name and password of a TubeHaus account, the same way TubeHaus' apps sign in. This needs your reverse proxy to let TubeHaus check the sign-in (as TubeHaus' Docker setup does).

  With a login, thumbnails are loaded from YouTube's image server (through degoog's image proxy), because the proxy can't log in to your instance.

  This doesn't work with single sign-on only (`HT_OIDC_ONLY=1`) or with a login gateway such as Authelia or Authentik in front of TubeHaus. See [Instances behind a login](#instances-behind-a-login) for those.

## Instances behind a login
If the engine can't log in to your instance, let degoog reach the TubeHaus server itself, past your reverse proxy. The TubeHaus server answers its YouTube API (`/api/v1/*`) without a sign-in. It only asks for one for the personal parts (libraries, history, ...) and those stay protected.

1. **Make the TubeHaus server reachable from degoog.** It listens on port `3010` (`HT_PORT`). Past your reverse proxy nobody has to sign in for the YouTube API, video streams and pictures, so never expose this port publicly. Pick what fits your setup:
   - **Docker:** put degoog and the TubeHaus server container in one network. With TubeHaus' compose file, for example:
     ```yaml
     services:
       tubehaus:
         networks: [default, tubehaus-api]
     networks:
       tubehaus-api: { external: true }
     ```
     Create the network once with `docker network create tubehaus-api` and add the same `networks` entries to degoog's container. The address is then `http://tubehaus:3010` (the container's service name).
   - **Same machine, without Docker:** `http://127.0.0.1:3010`.
   - **Another machine:** the TubeHaus server's address in your LAN or VPN, e.g. `http://192.168.1.20:3010`. Outside Docker the server only listens on `127.0.0.1` by default, so set `HT_BIND=0.0.0.0`, and make sure your firewall only lets your own network reach the port.
2. **Instance URL:** that address.
3. **Public URL:** the address you open TubeHaus at, e.g. `https://tube.example.com`.
4. Leave **Username / Password** empty.
5. **Thumbnails** come from YouTube's image server through degoog's image proxy, because the Public URL differs from the Instance URL. You don't need **Allow local network images** in degoog for this engine.

## Security notes
- **Everyone who can search on your degoog can use this engine.** With Username / Password set, their searches run with your login. That gives them TubeHaus' video search only, not your libraries or history.
- **Outgoing proxies.** If degoog sends engine requests through proxies (**Server settings > Proxy**), the searches to your TubeHaus instance go through them too. To connect directly, turn on **Override proxies** in this engine's advanced settings and leave **Proxy override list** empty.