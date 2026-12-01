# AUR package `openrobin-bin`

This folder holds the `PKGBUILD` for the AUR package `openrobin-bin`.
Nobody has uploaded it. The owner of the AUR account does that, after the first real release.

The package installs the release AppImage, unpacked into `/opt/openrobin`.
The app has no FUSE need. `pacman` updates it, so the in-app update check stays off.

## Update the package for a new release

1. Set `pkgver` in `PKGBUILD` to the new version and set `pkgrel=1`.
2. Run `updpkgsums`. It reads the files of the release and writes the SHA-256 sums.
3. Run `makepkg -si` to test the package on Arch Linux.
4. Run `makepkg --printsrcinfo > .SRCINFO`.
5. Push `PKGBUILD` and `.SRCINFO` to `ssh://aur@aur.archlinux.org/openrobin-bin.git`.
