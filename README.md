# degoog-tubehaus

Unofficial [degoog](https://github.com/degoog-org/degoog) extensions for [TubeHaus](https://github.com/biolend83/tubehaus), a self-hosted YouTube client:

- **TubeHaus Videos** (engine): search videos, channels and playlists, with search filters like `length:long` or `is:4k`, trending videos with `is:trending` and a channel's latest uploads with `channel:@handle`. [README](engines/tubehaus-videos/README.md)
- **TubeHaus Commands** (bang command, deprecated): `!tubehaus` for trending videos and a channel's latest uploads. Use the engine's `is:trending` and `channel:` instead. [README](plugins/tubehaus-commands/README.md)
- **TubeHaus Suggestions** (autocomplete): YouTube's search suggestions in degoog's search box. [README](autocomplete/tubehaus-suggestions/README.md)

**Install:** in degoog, open **Settings > Store > Add repository**, enter `https://github.com/Lur1fa/degoog-tubehaus` and install the ones you want. Each one asks for your TubeHaus address in its own settings. The engine's README explains the setup.

## Development
degoog installs each extension folder on its own, so code they share lives in `lib/tubehaus.js` and each folder keeps a copy. After changing it, run `scripts/sync-lib.sh`. Tests run with [Bun](https://bun.sh): `bun test`. GitHub also runs them on every push to `main` and every pull request.

## License
- The repository icon (`assets/home-search.svg`) is `home-search` from [Tabler Icons](https://tabler.io/icons), licensed under [MIT](https://github.com/tabler/tabler-icons/blob/main/LICENSE).
- The TubeHaus icon in the screenshots (`engines/tubehaus-videos/screenshots`, `plugins/tubehaus-commands/screenshots`, `autocomplete/tubehaus-suggestions/screenshots`) is from [TubeHaus](https://github.com/biolend83/tubehaus) and licensed under [AGPL-3.0](https://github.com/biolend83/tubehaus/blob/main/LICENSE).
- Everything else is MIT, see [LICENSE](LICENSE).