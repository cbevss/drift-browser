# drift.

A fast, gamer-friendly desktop web browser built on Electron.

## Download

Grab the latest build from the [Releases page](https://github.com/cbevss/drift-browser/releases/latest):

| File | For |
| --- | --- |
| `Drift-Windows-Installer-<version>.exe` | **Windows** 10/11 (64-bit). Run it and follow the installer. |
| `Drift-Linux-<version>.AppImage` | **Linux**, any distro. `chmod +x` it and run. Updates itself. |
| `Drift-Linux-<version>.deb` | **Linux**, Debian / Ubuntu / Mint. `sudo apt install ./Drift-Linux-<version>.deb` |

The Windows installer and the Linux AppImage update automatically: Drift checks GitHub
in the background, downloads the new version, and installs it the next time you close it.
(Settings → About → *Update Drift automatically* turns this off.) The `.deb` is updated by
installing the newer `.deb`.

## Features

- Google search by default, with the **drift.** badge on results
- Bookmarks, history, downloads and a performance panel
- Built-in ad and tracker blocker, HTTPS upgrade, Do Not Track / GPC
- VPN: routes traffic through your own SOCKS5 / HTTP proxy or VPN provider
- Price compare on shopping and game stores
- Game mode: notices when a game is running and turns Drift down (sleeps tabs, lowers priority, stops animations)
- Sleeping tabs, GPU acceleration toggle, animations you can switch off
- Opens folders in the Slate file explorer when it's installed

## Build from source

```sh
npm install
npm start            # run it
npm run dist         # Windows installer -> dist/
npm run dist:linux   # Linux AppImage + .deb -> dist/ (run on Linux)
```

## Releasing

1. Bump `version` in `package.json`.
2. Commit, then tag and push: `git tag v1.2.0 && git push --tags`.
3. GitHub Actions builds the Windows and Linux installers and publishes the release.
   Installed copies pick it up on their next update check.
