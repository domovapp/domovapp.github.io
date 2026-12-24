@echo off
rem Domovapp Server от командния ред, в прозорец на администратор. Без нищо отзад показва командите.
"%~dp0node.exe" --disable-warning=ExperimentalWarning "%~dp0server\host.ts" %*
