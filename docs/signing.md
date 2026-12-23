# Signing updates

An installed TikNova compares an update with the checksum that lies next to it. That finds a damaged download, but whoever could change a release could change the checksum too. A signature closes that gap: it is made with a key that is only on the owner's computer.

Everything for it is in place and **not switched on yet**: `PUBLIC_KEY` in `tiknova/updater.py` is empty.

## Switching it on, once

1. `python scripts/sign_release.py key` makes the key in `~/.tiknova-release-key` and prints the line for `tiknova/updater.py`. Keep a copy of that file in a safe place. **If it is lost, installed copies refuse every later update**, and streamers have to download the next version by hand.
2. Put the line into `tiknova/updater.py` and release a version. That version still arrives without a signature check; from then on every update needs a signature.

## For every release after that

1. Push the tag as always and wait until the release is published.
2. `gh release download v2.3.0 --dir downloads --pattern "TikNova-*"`
3. `python scripts/sign_release.py 2.3.0 downloads/TikNova-*`
4. `gh release upload v2.3.0 downloads/*.sig`

Until step 4 is done, installed copies say that the update is not signed and stay as they are. The signature covers the name, the version and the checksum of a download, so an old one cannot be offered as a new one.

This is not the signature Windows and macOS ask for. Those cost money: an Apple developer account for macOS, a certificate or a signing service for Windows.
