# TubeHaus Commands

> **Deprecated:** use the [TubeHaus Videos engine](https://github.com/Lur1fa/degoog-tubehaus/tree/main/engines/tubehaus-videos#usage) instead: `!th is:trending`, `!th trending:music` and `!th channel:@handle` show the same lists. The engine shares degoog's handling of searches, including its proxy override: this command can't reach an Instance URL like `http://tubehaus:3010` when degoog uses outgoing proxies, because degoog gives bang commands no proxy override. The command keeps working for now and gets no new features.

> **Attention:** Requires a [TubeHaus](https://github.com/biolend83/tubehaus) instance (version 1.6 or newer).

A bang command for degoog: TubeHaus' trending videos, or a channel's latest uploads. The results show in the **Videos** tab like a search, as TubeHaus links, YouTube links or both.

## Usage
| Type | Shows |
|---|---|
| `!tubehaus` or `!tubehaus trending` | Trending videos |
| `!tubehaus trending music` | Trending in one category: `music`, `gaming`, `news`, `movies` or `sports` |
| `!tubehaus @handle` | A channel's latest uploads, by its handle |
| `!tubehaus <channel name>` | The latest uploads of the first channel TubeHaus finds by that name |
| `!tubehaus <channel link>` | A channel's latest uploads, from a YouTube or TubeHaus link to it (`/channel/`, `/@handle`, `/c/` or `/user/`). A link to anything else shows "No channel found" |

`!tube` works the same.

A channel whose name starts with "trending" is reached with its `@handle` or link.

## Configuration
The connection settings work as in the [TubeHaus Videos engine](https://github.com/Lur1fa/degoog-tubehaus/tree/main/engines/tubehaus-videos), so use the same values there and here:
- **Instance URL (required)**: the address degoog uses to reach TubeHaus. Redirects aren't followed, so use the final address.
- **Public URL (optional)**: the address for the TubeHaus links, if it differs from the Instance URL.
- **Results**: TubeHaus links, YouTube links or both.
- **Region (optional)**: a two-letter country code for the trending list, e.g. `DE`. Empty: TubeHaus' default.
- **Username / Password (optional)**: only for a login in front of TubeHaus and only sent to an `https://` Instance URL.

degoog keeps each extension's settings apart, which is why they're asked for again here.

## Notes
- If TubeHaus can't be reached, whoever has unlocked degoog's settings sees why in the results. Everyone else sees degoog's usual "Search failed. Please try again." and the reason goes to degoog's log.
- **Everyone who can search on your degoog can use this command**, with your login if you set one. That gives them trending lists and channel uploads only, not your libraries or history.
- degoog's rate limit for searches applies to this command too: each use can make TubeHaus ask YouTube twice.
- If degoog sends requests through outgoing proxies (**Server settings > Proxy**), this command's requests go through them too.
