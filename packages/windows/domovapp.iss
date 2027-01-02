; Инсталаторът за Windows. Прави се в GitHub: .github/workflows/installers.yml
#define Version GetEnv('DOMOVAPP_VERSION')

[Setup]
AppId={{6E1C4B0A-52D7-4B7E-9C39-0D6A1F3B8E27}
AppName=Domovapp Server
AppVersion={#Version}
AppPublisher=Domovapp
AppPublisherURL=https://domovapp.github.io
AppSupportURL=https://github.com/domovapp/domovapp.github.io/issues
VersionInfoVersion={#Version}
DefaultDirName={autopf}\Domovapp
DisableWelcomePage=no
DisableDirPage=yes
DisableProgramGroupPage=yes
DefaultGroupName=Domovapp
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=out
OutputBaseFilename=Domovapp-Server-Setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
WizardImageFile=panel.bmp
WizardSmallImageFile=logo.bmp
SetupIconFile=domovapp.ico
UninstallDisplayIcon={app}\Domovapp.exe
UninstallDisplayName=Domovapp Server
CloseApplications=force
RestartApplications=no

[Languages]
Name: "bg"; MessagesFile: "compiler:Languages\Bulgarian.isl"

[Messages]
bg.WelcomeLabel2=Инсталаторът ще сложи Domovapp Server {#Version} на този компютър.%n%nСървърът тръгва сам при всяко включване. Данните остават на компютъра, а при обновяване се пазят.

[Tasks]
Name: "ikona"; Description: "Икона на работния плот"
Name: "mrezha"; Description: "Да се отваря и от другите устройства в домашната мрежа"; Flags: unchecked

[InstallDelete]
; Да не остават файлове от старата версия.
Type: filesandordirs; Name: "{app}\build"
Type: filesandordirs; Name: "{app}\server"
Type: filesandordirs; Name: "{app}\src"

[Files]
Source: "stage\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{group}\Domovapp"; Filename: "{app}\Domovapp.exe"
Name: "{group}\Проба от телефон (временен адрес)"; Filename: "{app}\Domovapp.exe"; Parameters: "proba"
Name: "{group}\Настройки на сървъра"; Filename: "{app}\Domovapp.exe"; Parameters: "nastroyki"
Name: "{group}\Файл за проверка"; Filename: "{app}\Domovapp.exe"; Parameters: "proverka"
Name: "{autodesktop}\Domovapp"; Filename: "{app}\Domovapp.exe"; Tasks: ikona

[Run]
Filename: "{app}\Domovapp.exe"; Description: "Отвори Domovapp"; Flags: postinstall nowait skipifsilent runasoriginaluser

[UninstallRun]
Filename: "{app}\node.exe"; Parameters: """{app}\server\host.ts"" mahni"; Flags: runhidden; RunOnceId: "usluga"

[Code]
var
  Seen: Boolean;

{ При обновяване отметката за мрежата показва как е сега, а не какво е било избрано първия път. }
procedure CurPageChanged(CurPageID: Integer);
var
  S: AnsiString;
begin
  if (CurPageID <> wpSelectTasks) or Seen or WizardSilent then exit;
  Seen := True;
  if LoadStringFromFile(ExpandConstant('{commonappdata}\Domovapp\nastroyki.txt'), S) then
    if Pos(#10 + 'HOST=127.0.0.1', String(S)) > 0 then WizardSelectTasks('!mrezha') else WizardSelectTasks('mrezha');
end;

{ Затваря всичко, което работи от папката на програмата („Проба от телефон“ също), и чака Windows да пусне файловете.
  Само по пътя на файла, а не с поддървото: браузър, отворен от Domovapp, не се пипа. Връща False, ако файл още е зает. }
function CloseAll: Boolean;
var
  Code: Integer;
  S: String;
begin
  S := '$a = ''' + ExpandConstant('{app}') + '\''; $c = ''' + ExpandConstant('{commonappdata}') + '\Domovapp\cloudflared.exe''; ' +
    'foreach ($i in 1..40) { ' +
    'Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -like ($a + ''*'') -or $_.ExecutablePath -eq $c) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; ' +
    '$busy = $false; ' +
    'foreach ($f in ''node.exe'', ''Domovapp.exe'') { if (Test-Path -LiteralPath ($a + $f)) { ' +
    'try { [IO.File]::Open($a + $f, ''Open'', ''ReadWrite'', ''None'').Close() } catch [IO.IOException], [UnauthorizedAccessException] { $busy = $true } catch { } } }; ' +
    'if (-not $busy) { exit 0 }; Start-Sleep -Milliseconds 500 }; exit 3';
  if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), '-NoProfile -NonInteractive -Command "' + S + '"', '', SW_HIDE, ewWaitUntilTerminated, Code) then Code := -1;
  Log('zatvaryane: ' + IntToStr(Code));
  Result := Code <> 3;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  // При обновяване: сървърът записва всичко и спира, преди файловете му да се сменят.
  Exec(ExpandConstant('{sys}\net.exe'), 'stop Domovapp', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := '';
  // Зает файл значи прекъснато инсталиране, след като старите файлове вече са изтрити. Затова се спира тук, докато нищо не е пипнато.
  if CloseAll then exit;
  Exec(ExpandConstant('{sys}\net.exe'), 'start Domovapp', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := 'Друга програма държи файловете на Domovapp. Нищо не е променено. Рестартирайте компютъра и пуснете инсталатора пак.';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
  Lan: String;
begin
  if CurStep <> ssPostInstall then exit;
  WizardForm.StatusLabel.Caption := 'Пускане на сървъра…';
  { Когато Domovapp се обновява сам, мрежата остава каквато е. }
  if ExpandConstant('{param:obnovi|0}') = '1' then Lan := ''
  else if WizardIsTaskSelected('mrezha') then Lan := ' mrezha'
  else Lan := ' samo-tuk';
  if not Exec(ExpandConstant('{app}\node.exe'), ExpandConstant('--disable-warning=ExperimentalWarning "{app}\server\host.ts" nastroi') + Lan, ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code) then Code := -1;
  Log('nastroi: ' + IntToStr(Code));
  if Code <> 0 then
    SuppressibleMsgBox('Файловете са сложени, но сървърът не тръгна.' + #13#10 + 'Какво се е случило, пише в:' + #13#10 + ExpandConstant('{commonappdata}\Domovapp\instalirane.log'), mbError, MB_OK, IDOK);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep <> usPostUninstall) or UninstallSilent then exit;
  if MsgBox('Програмата е махната. Данните на входа са запазени в ' + ExpandConstant('{commonappdata}\Domovapp') + '.' + #13#10#13#10 + 'Да ги изтрия ли завинаги, заедно с архивите?', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
    DelTree(ExpandConstant('{commonappdata}\Domovapp'), True, True, True);
end;
