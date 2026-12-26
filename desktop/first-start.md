## Starting VacuumAdventure for the first time

Living room, garden and Station Shine are free. The downloads are not signed yet, so Windows and macOS ask once whether you trust the game.

- **Windows 10 and 11:** run `VacuumAdventure-Windows-Setup.exe`; it needs no administrator. Or unpack `VacuumAdventure-Windows.zip` anywhere and start `VacuumAdventureApp.exe`, without installing anything. If a blue window says "Windows protected your PC", choose **More info**, then **Run anyway**.
- **macOS:** open the `.dmg` (`VacuumAdventure-macOS.dmg` for Apple silicon, `VacuumAdventure-macOS-Intel.dmg` for Intel) and drag **VacuumAdventure** onto the Applications folder. Start it once from there; macOS refuses. Open System Settings > **Privacy & Security**, scroll down and choose **Open Anyway**. On macOS 14 and older you can also right-click the app and choose **Open**. The `.zip` holds the same app.
- **Linux** (64 bit, Ubuntu 22.04, Debian 12, Fedora 36 or newer), one of these:
  - **AppImage:** one file for every system. Allow it to run (Properties > Permissions, or `chmod +x VacuumAdventure-Linux.AppImage`) and open it. If nothing happens, your system lacks FUSE; start it with `--appimage-extract-and-run`.
  - **.deb** for Ubuntu, Debian and Mint: `sudo apt install ./VacuumAdventure-Linux.deb`
  - **.rpm** for Fedora and openSUSE: `sudo dnf install ./VacuumAdventure-Linux.rpm`
  - **.tar.gz:** unpack it and start `VacuumAdventure` inside the folder.
- **Android** (8 or newer; phones, tablets and TVs with Android TV or Google TV): open `VacuumAdventure-Android.apk`. Android asks whether the app you opened it with may install apps: allow it, go back and choose **Install**. On a TV, bring the file there with a USB stick and open it with a file app.

From then on the game updates itself, whichever download you chose: it says when there is a newer version, and one button in Settings > Updates installs it. With the `.deb` and the `.rpm` your system asks for your password for that, and Android asks whether the game may be updated.

To see that your download is the published one, compare its checksum with the `.sha256` file next to it: `certutil -hashfile VacuumAdventure-Windows-Setup.exe SHA256` on Windows, `shasum -a 256` and the file name on macOS and Linux.
