## Starting TikNova for the first time

The downloads are not signed yet, so Windows and macOS ask once whether you trust the app.

- **Windows 10 and 11:** unpack `TikNova-Windows.zip` and start `TikNova.exe`. If a blue window says "Windows protected your PC", choose **More info**, then **Run anyway**.
- **macOS:** unpack the download (`TikNova-macOS.zip` for Apple silicon, `TikNova-macOS-Intel.zip` for Intel) and move **TikNova** into your Applications folder. Start it once; macOS refuses. Open System Settings > **Privacy & Security**, scroll down and choose **Open Anyway**. On macOS 14 and older you can also right-click the app and choose **Open**.
- **Linux:** unpack `TikNova-Linux.tar.gz` and start `TikNova` inside the folder. It is made for Ubuntu 22.04, Linux Mint 21, Debian 12, Fedora 36 and everything newer. TikNova opens in a window of its own; closing it ends TikNova. Where no window can be opened, the dashboard opens in your browser; then close the app with Settings > Quit TikNova.

A virus scanner may be suspicious of an unsigned app that can press keys for you. To see that your download is the published one, compare its checksum with the `.sha256` file next to it: `certutil -hashfile TikNova-Windows.zip SHA256` on Windows, `shasum -a 256` and the file name on macOS and Linux.
