; Instalador do Anotaí para Windows.
; Cria o atalho "Anotaí" (área de trabalho e menu Iniciar) que abre o app em janela própria,
; sem barra de endereço, usando o Microsoft Edge ou o Google Chrome já instalados.
; Gerado pelo GitHub Actions: iscc /DAppUrl=https://USUARIO.github.io/Anotai/ Anotai.iss

#ifndef AppUrl
  #define AppUrl "https://example.github.io/Anotai/"
#endif
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif

[Setup]
AppId={{B7E2A6C4-5D1F-4C8A-9E3B-2A6F0C7D4E11}
AppName=Anotaí
AppVersion={#AppVersion}
AppPublisher=Anotaí
DefaultDirName={autopf}\Anotai
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=output
OutputBaseFilename=Anotai-Setup
SetupIconFile=Anotai.ico
UninstallDisplayIcon={app}\Anotai.ico
UninstallDisplayName=Anotaí
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "desktopicon"; Description: "Criar um atalho na área de trabalho"; GroupDescription: "Atalhos:"

[Files]
Source: "Anotai.ico"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autodesktop}\Anotaí"; Filename: "{code:BrowserExe}"; Parameters: "{code:BrowserArgs}"; IconFilename: "{app}\Anotai.ico"; Comment: "Abrir o Anotaí"; Tasks: desktopicon
Name: "{autoprograms}\Anotaí"; Filename: "{code:BrowserExe}"; Parameters: "{code:BrowserArgs}"; IconFilename: "{app}\Anotai.ico"; Comment: "Abrir o Anotaí"

[Run]
Filename: "{code:BrowserExe}"; Parameters: "{code:BrowserArgs}"; Description: "Abrir o Anotaí agora"; Flags: nowait postinstall skipifsilent

[Code]
var
  BrowserPath: String;

function TryPath(const P: String): Boolean;
begin
  Result := (P <> '') and FileExists(P);
  if Result then BrowserPath := P;
end;

function FindBrowser: String;
var
  Pf64: String;
begin
  if BrowserPath <> '' then
  begin
    Result := BrowserPath;
    Exit;
  end;
  Pf64 := GetEnv('ProgramW6432');
  if not TryPath(ExpandConstant('{commonpf32}') + '\Microsoft\Edge\Application\msedge.exe') then
  if not TryPath(Pf64 + '\Microsoft\Edge\Application\msedge.exe') then
  if not TryPath(Pf64 + '\Google\Chrome\Application\chrome.exe') then
  if not TryPath(ExpandConstant('{commonpf32}') + '\Google\Chrome\Application\chrome.exe') then
  if not TryPath(ExpandConstant('{localappdata}') + '\Google\Chrome\Application\chrome.exe') then
    BrowserPath := '';
  Result := BrowserPath;
end;

function BrowserExe(Param: String): String;
begin
  Result := FindBrowser;
  if Result = '' then
    Result := ExpandConstant('{win}\explorer.exe');
end;

function BrowserArgs(Param: String): String;
begin
  if FindBrowser = '' then
    Result := '{#AppUrl}'
  else
    Result := '--app={#AppUrl}';
end;
