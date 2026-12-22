# TubeHaus Videos

> **Attention:** Requires a [TubeHaus](https://github.com/biolend83/tubehaus) instance (version 1.6 or newer).

Use your TubeHaus instance to search for YouTube videos, channels and playlists in degoog and return them as TubeHaus links, YouTube links or both.

The same repository has a companion: [TubeHaus suggestions](https://github.com/Lur1fa/degoog-tubehaus/tree/main/autocomplete/tubehaus-suggestions) (YouTube's search suggestions in degoog's search box). Trending videos and a channel's latest uploads, which the [TubeHaus commands](https://github.com/Lur1fa/degoog-tubehaus/tree/main/plugins/tubehaus-commands) bang command showed, are now part of this engine: see **Trending and channels** under [Usage](#usage).

TubeHaus answers in the Invidious API format, so this engine uses its `/api/v1/search` endpoint. TubeHaus doesn't serve Invidious' classic HTML pages, which is why the Invidious engine (it reads the HTML search page) doesn't work with it.

Adapted from the [Invidious Videos engine](https://codeberg.org/devinside/devinside-degoog/src/branch/main/engines/invidious-videos) by [devinside](https://codeberg.org/devinside).

## Usage
- **Where to find**  
The engine is added to the **Videos** tab.
---
- **How to use**  
The default bang is `!th <your-search>`. The setting "Results" decides whether you get TubeHaus links, YouTube links or both. You can also filter in the Videos search: `yt: <your-search>` shows only YouTube links, `th: <your-search>` only TubeHaus links. This works together with the bang too, e.g. `!th yt: <your-search>`.
---
- **Search filters**  
Add any of these words to a search, anywhere in it, e.g. `!th lofi length:long sort:new is:4k`. They're taken out of the search text and passed to TubeHaus:

  | Word | Shows |
  |---|---|
  | `length:short` / `length:medium` / `length:long` | Videos under 4 minutes / 4 to 20 minutes / over 20 minutes |
  | `sort:new` / `sort:views` / `sort:rating` | Newest first / most viewed first / best rated first (default: most relevant) |
  | `type:video` / `type:channel` / `type:playlist` / `type:all` | One kind of result only, or all of them |
  | `is:live`, `is:hd`, `is:4k`, `is:hdr`, `is:360`, `is:3d`, `is:vr180`, `is:creativecommons` | Videos that are live now, in HD, 4K, HDR, 360°, 3D or VR180, or under a Creative Commons license |
  | `has:subtitles`, `has:location` | Videos with subtitles, or with a location |
  | `is:shorts` | Only YouTube Shorts, even with "Hide Shorts" on |

  `is:` and `has:` words can be combined. A word that isn't on this list (like `type:o`) stays part of the search. Other video engines in the Videos tab get these words as plain text, so use them with `!th`.
---
- **Trending and channels**  
These words show a list instead of a normal search:

  | Word | Shows |
  |---|---|
  | `is:trending` | Trending videos, e.g. `!th is:trending` |
  | `trending:music` / `trending:gaming` / `trending:news` / `trending:movies` / `trending:sports` | Trending videos of one kind |
  | `channel:@handle` | A channel's latest uploads, by its handle. The `@` can be left out: `!th channel:mkbhd` |
  | `channel:<link>` / `channel:<ID>` | A channel's latest uploads, from a YouTube or TubeHaus link to it (`/channel/`, `/@handle`, `/c/` or `/user/`) or its channel ID (`UC...`) |
  | `channel:@handle is:shorts` | The channel's Shorts |
  | `channel:@handle is:live` | The channel's live streams: live now, upcoming and past |
  | `channel:@handle type:playlist` | The channel's playlists |
  | `channel:@handle <words>` | That channel's videos that match the words, e.g. `!th channel:@mkbhd iphone review`. Works with every form of `channel:` above |

  With `is:trending` and `trending:`, other words in the search are ignored; with `channel:`, they search that channel (`is:shorts` then keeps only the Shorts it finds). Other search filters like `length:long` don't apply to these lists, but `yt:` / `th:` and "Results" still decide the links. Trending follows degoog's region and language. A channel is found by its handle, link or ID only, never by its name. To find a channel's handle, search with `type:channel`. A channel that doesn't exist, or a link to something that isn't a channel, shows no results. Trending and a channel's uploads, Shorts, live streams and playlists are one page each; a search inside a channel has more pages.
---
- **What you get**  
  - Videos, channels and playlists, with the channel's picture and a "Channel" or "Playlist" label in place of the length.
  - Videos from the last week have their upload date. Older ones don't: YouTube only says "2 years ago", which could be any day of a whole year.
  - Videos from YouTube's own suggestion rows ("People also watched", ...) are left out, because they aren't results for your search.
  - Live streams say "LIVE" and upcoming streams and premieres "Upcoming" in place of the length, with YouTube's "N watching" or "Scheduled for ..." next to them.
  - YouTube links to Shorts open YouTube's Shorts player.
---

## Configuration
- **Instance URL (required)**  
The address degoog uses to search your TubeHaus instance (without trailing slash). Usually the address you open TubeHaus at. Redirects aren't followed, so use the final address (for example `https://` if your server redirects plain HTTP there). If degoog can't get past the login in front of TubeHaus, use the address of the TubeHaus server itself, see [Instances behind a login](#instances-behind-a-login).
---
- **Public URL (optional)**  
The address used for the TubeHaus links in your results, if it differs from the Instance URL (without trailing slash). If it's set, thumbnails and channel pictures are loaded from YouTube's image servers (through degoog's image proxy), so the Instance URL doesn't show up in your result pages.
---
- **Results**  
  - TubeHaus => Shows only TubeHaus links
  - YouTube => Shows only YouTube links
  - Both => Shows both results
---
- **Channels and playlists** (on by default)  
Also show channels and playlists that match. Turn it off for videos only; `type:channel` or `type:playlist` in a search still finds them.
---
- **Hide Shorts** (off by default)  
Leave YouTube Shorts out of the results.
---
- **Username / Password (optional)**  
Sent as HTTP basic auth with every search and only to an `https://` Instance URL: basic auth isn't encrypted, so the engine won't send it over plain HTTP, not even to `localhost` (degoog's outgoing proxies would see it). Only needed if your instance asks for a login:
  - **Basic auth in front of TubeHaus** (in your reverse proxy, or `TUBEHAUS_AUTH=basic` in TubeHaus' Docker setup): that user name and password.
  - **TubeHaus accounts** (`HT_ACCOUNTS=1`, or `TUBEHAUS_AUTH=accounts` in TubeHaus' Docker setup): the name and password of a TubeHaus account, the same way TubeHaus' apps sign in. This needs your reverse proxy to let TubeHaus check the sign-in (as TubeHaus' Docker setup does).

  Put the login only here, never in the Instance URL or Public URL (`https://me:pw@...`): those addresses show up in your results, so the engine refuses them with a login in them.

  With a login, thumbnails and channel pictures are loaded from YouTube's image servers (through degoog's image proxy), because the proxy can't log in to your instance.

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
   - **Another machine:** the TubeHaus server's address in your LAN or VPN, e.g. `http://192.168.1.20:3010`. Outside Docker the server only listens on `127.0.0.1` by default, so set `HT_BIND=0.0.0.0` and make sure your firewall only lets your own network reach the port.
2. **Instance URL:** that address.
3. **Public URL:** the address you open TubeHaus at, e.g. `https://tube.example.com`.
4. Leave **Username / Password** empty.
5. **Thumbnails and channel pictures** come from YouTube's image servers through degoog's image proxy, because the Public URL differs from the Instance URL. You don't need **Allow local network images** in degoog for this engine.

## Security notes
- **Everyone who can search on your degoog can use this engine.** With Username / Password set, their searches run with your login. That gives them TubeHaus' video search only, not your libraries or history.
- **Outgoing proxies.** If degoog sends engine requests through proxies (**Server settings > Proxy**), the searches to your TubeHaus instance go through them too. To connect directly, turn on **Override proxies** in this engine's advanced settings and leave **Proxy override list** empty.
- **If degoog can't reach TubeHaus,** the search page only says so. The reason, which can contain the Instance URL's host, is in degoog's log.