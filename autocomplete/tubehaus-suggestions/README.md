# TubeHaus Suggestions

> **Attention:** Requires a [TubeHaus](https://github.com/biolend83/tubehaus) instance (version 1.6 or newer).

YouTube's search suggestions in degoog's search box, asked through your TubeHaus instance. degoog never contacts YouTube for them: TubeHaus does.

## Configuration
The connection settings work as in the [TubeHaus Videos engine](https://github.com/Lur1fa/degoog-tubehaus/tree/main/engines/tubehaus-videos), so use the same values there and here:
- **Instance URL (required)**: the address degoog uses to reach TubeHaus. Redirects aren't followed, so use the final address.
- **Username / Password (optional)**: only for a login in front of TubeHaus and only sent to an `https://` Instance URL.
- **Connect directly** (off by default): turn it on if degoog uses outgoing proxies (**Server settings > Proxy**) and your Instance URL is an address in your network, like `http://tubehaus:3010`. The proxies can't reach that address, and degoog has no proxy override for suggestion providers as it has for engines. With it on, the suggestions go straight to the Instance URL, which also skips degoog's `DEGOOG_OUTGOING_ALLOWED_HOSTS` and **Outgoing transport** for them.

degoog keeps each extension's settings apart, which is why they're asked for again here. **Score** (in the advanced settings) decides where these suggestions go among those of your other suggestion providers.

## Notes
- degoog asks for suggestions as people type, so your TubeHaus gets a request for most of what anyone types into your degoog's search box. TubeHaus keeps answers for an hour and degoog keeps them too.
- Suggestions are about YouTube searches, so they also show up when someone searches the web.
- **Everyone who can search on your degoog uses this**, with your login if you set one.
