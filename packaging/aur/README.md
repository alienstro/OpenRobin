# AUR package `openrobin-bin`

This folder holds the `PKGBUILD` for the AUR package `openrobin-bin`.
Nobody has uploaded it. The owner of the AUR account does that, after the first real release.

The package installs the release AppImage, unpacked into `/opt/openrobin`.
The app has no FUSE need. `pacman` updates it, so the in-app update check stays off.

## Update the package for a new release

1. Download the `PKGBUILD` file of the release. The release workflow made it, with the real
   version and the real SHA-256 sums. The `PKGBUILD` in the repository has placeholder sums on
   purpose, so `makepkg` stops on it.
2. Or set `pkgver` and `pkgrel=1` by hand and run `updpkgsums` after you check the files.
3. Run `makepkg -si` to test the package on Arch Linux.
4. Run `makepkg --printsrcinfo > .SRCINFO`.
5. Push `PKGBUILD` and `.SRCINFO` to `ssh://aur@aur.archlinux.org/openrobin-bin.git`.
