# Creates the desktop shortcut. conhost --headless runs Node without a console window.
$node = (Get-Command node).Source
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Kota.lnk'))
$link.TargetPath = "$env:SystemRoot\System32\conhost.exe"
$link.Arguments = "--headless `"$node`" `"$PSScriptRoot\ac.js`""
$link.WorkingDirectory = $PSScriptRoot
$link.IconLocation = "$PSScriptRoot\kota.ico"
$link.Save()
