@echo off
title Gestion Projet Claude
cd /d "%~dp0"
if not exist node_modules call npm install
call npm start
if errorlevel 1 pause
