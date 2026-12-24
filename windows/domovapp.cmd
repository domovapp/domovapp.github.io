@echo off
rem Команди за администратора на сървъра:
rem   domovapp parola ime@example.com    нова парола за човек
rem   domovapp telefon ime@example.com   маха втората защита при изгубен телефон
if "%~2"=="" (
  echo domovapp parola ime@example.com
  echo domovapp telefon ime@example.com
  exit /b 1
)
set "DATA_DIR=%ProgramData%\Domovapp\danni"
"%~dp0node.exe" --disable-warning=ExperimentalWarning "--env-file-if-exists=%ProgramData%\Domovapp\nastroyki.txt" "%~dp0server\main.ts" %*
