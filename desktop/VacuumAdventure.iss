; The installer of VacuumAdventure for Windows, made with Inno Setup (https://jrsoftware.org/isinfo.php) by scripts/build_desktop.py, which
; gives it Version, Folder (the game, one file, and what may be read about it), Icon and Output.
;
; It installs for one account and asks for no administrator. So the game may replace itself later (tiknova/updater.py), and it does: no
; update needs this installer again. The player's progress and levels lie in %LOCALAPPDATA%\VacuumAdventure and stay there when it is removed.

#define Name "VacuumAdventure"
#define Exe "VacuumAdventureApp.exe"

[Setup]
; Windows knows the installed game by this (the updater writes the new version there: UNINSTALL in tiknova/install.py). Never change it.
AppId={#Name}
AppName={#Name}
AppVersion={#Version}
AppVerName={#Name}
AppPublisher=gamernova.net
AppPublisherURL=https://vacuumadventure.com
AppSupportURL=https://github.com/Crypto90/VacuumAdventure
AppCopyright=Copyright (C) 2026 gamernova.net (Crypto90)
VersionInfoVersion={#Version}.0
; While the game runs its file cannot be replaced or removed: the installer and the removal ask to close it first (LOCK in tiknova/program.py).
AppMutex=VacuumAdventure_SingleInstance_Mutex
PrivilegesRequired=lowest
DefaultDirName={autopf}\{#Name}
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
SetupIconFile={#Icon}
UninstallDisplayIcon={app}\{#Exe}
UninstallDisplayName={#Name}
WizardStyle=modern
Compression=lzma2/fast
SolidCompression=yes
OutputDir={#Output}
OutputBaseFilename=VacuumAdventure-Windows-Setup

; English first, then every language of the game that Inno Setup brings. It takes the one of the computer by itself.
[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
#define Language(str Code, str File) FileExists(AddBackslash(CompilerPath) + "Languages\" + File + ".isl") ? "Name: """ + Code + """; MessagesFile: ""compiler:Languages\" + File + ".isl""" : ""
#emit Language("cs", "Czech")
#emit Language("de", "German")
#emit Language("el", "Greek")
#emit Language("es", "Spanish")
#emit Language("fr", "French")
#emit Language("hu", "Hungarian")
#emit Language("it", "Italian")
#emit Language("ja", "Japanese")
#emit Language("ko", "Korean")
#emit Language("nl", "Dutch")
#emit Language("pl", "Polish")
#emit Language("pt", "BrazilianPortuguese")
#emit Language("ro", "Romanian")
#emit Language("ru", "Russian")
#emit Language("sv", "Swedish")
#emit Language("th", "Thai")
#emit Language("tr", "Turkish")
#emit Language("uk", "Ukrainian")

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#Folder}\{#Exe}"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Folder}\*.txt"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{app}\{#Exe}"
Name: "{autodesktop}\{#Name}"; Filename: "{app}\{#Exe}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#Exe}"; Description: "{cm:LaunchProgram,{#Name}}"; Flags: nowait postinstall skipifsilent

; What an update may have left behind when the computer was switched off in the middle of it.
[UninstallDelete]
Type: files; Name: "{app}\{#Exe}.previous"
Type: filesandordirs; Name: "{app}\.{#Name}-update"
