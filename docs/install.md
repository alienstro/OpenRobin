# Install OpenRobin

Get the files from the [releases page](https://github.com/alienstro/OpenRobin/releases).
Each release has a `SHA256SUMS` file. Check your download with `sha256sum -c SHA256SUMS --ignore-missing`
(Linux) or `shasum -a 256 -c SHA256SUMS --ignore-missing` (macOS).

## Linux (AppImage)

1. Download `OpenRobin-<version>-x86_64.AppImage` (Intel and AMD) or
   `OpenRobin-<version>-arm64.AppImage` (Arm).
2. Rename the file to a name with no version, such as `OpenRobin-x86_64.AppImage`. An update
   writes the new file with the version of the new release in its name when the old name has a
   version. Then a desktop file or a launcher that holds the old name starts nothing.
3. Make the file run: `chmod +x OpenRobin-x86_64.AppImage`.
4. Start it: `./OpenRobin-x86_64.AppImage`. A tray icon opens the welcome tour.

If the start fails with a FUSE error, install `fuse2` (Arch) or `libfuse2` (Debian, Ubuntu).
You can also run `./OpenRobin-x86_64.AppImage --appimage-extract-and-run`.

### Push-to-talk on Wayland (KDE Plasma and others)

The shortcut portal needs a desktop file that is named `dev.openrobin.OpenRobin.desktop`. An
AppImage has none. Without it, the portal answers `App info not found for 'dev.openrobin.OpenRobin'`
and the push-to-talk shortcut does not work. Make the file once. Use the full path of your
AppImage in `Exec`:

```sh
mkdir -p ~/.local/share/applications
cat > ~/.local/share/applications/dev.openrobin.OpenRobin.desktop <<'EOF'
[Desktop Entry]
Type=Application
Name=OpenRobin
Exec=/full/path/to/OpenRobin-x86_64.AppImage
Icon=dialog-information
Terminal=false
Categories=Utility;
EOF
```

Then start OpenRobin. The portal asks you to confirm the shortcut. The Arch package (below)
installs this file for you. On X11 and macOS you need no file.

## Arch Linux (AUR)

The package `openrobin-bin` installs the AppImage, unpacked, and a desktop file.

```sh
yay -S openrobin-bin
```

The package is not on the AUR yet. The `PKGBUILD` is in [packaging/aur](../packaging/aur).

## macOS

You need macOS 14 or later. The app has no Apple signature, so macOS blocks the first start.

1. Download `OpenRobin-<version>-arm64.dmg` (Apple Silicon) or `OpenRobin-<version>-x64.dmg` (Intel).
2. Open the `.dmg` and drag **OpenRobin** to **Applications**.
3. Right-click **OpenRobin** in Applications and choose **Open**. Then choose **Open** again.
   Or run `xattr -dr com.apple.quarantine /Applications/OpenRobin.app` in Terminal.
4. Allow the microphone, Screen Recording and Accessibility in System Settings when the tour asks.
   At the end, the tour restarts OpenRobin one time, so that Screen Recording works.

## Browser extension

Each release has two zip files: `OpenRobin-extension-chromium-<tag>.zip` and
`OpenRobin-extension-firefox-<tag>.zip`. Unzip one into a folder and load it as an unpacked
extension. The steps are in [browser-extension.md](browser-extension.md).

## Make a release (for the owner)

1. Set `version` in `package.json` and in `extension/manifest.json`. Merge the change.
2. Push a tag: `git tag v0.1.0 && git push origin v0.1.0`.
3. The **Release** workflow builds the files and makes a **draft** release.
4. Read the draft, check the files and press **Publish release**.
5. Update `pkgver` in `packaging/aur/PKGBUILD`, run `updpkgsums` and push to the AUR.

## Updates

- **Linux AppImage:** the app checks for a new version at start and once a day, and loads it in the
  background. It asks before it restarts. You can turn the checks off in Settings › Updates, and
  press **Check now** at any time.
- **macOS:** the app has no Apple signature, so it cannot update itself. It shows "A new version is
  out" with a link. Download the new `.dmg` from that link.
- **Arch (AUR):** use `yay -Syu`. The app does no check.

The release workflow uploads the `latest-linux*.yml` files for the updater. Do not delete them from a
release.
