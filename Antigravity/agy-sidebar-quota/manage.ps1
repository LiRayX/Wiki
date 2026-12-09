param(
    [ValidateSet('Install', 'Uninstall', 'Start', 'Repair', 'Status')][string]$Action = 'Install',
    [string]$NodePath,
    [switch]$OpenAntigravity
)

$ErrorActionPreference = 'Stop'
$installDir = Join-Path $env:APPDATA 'AgySidebarQuota'
$previousDir = Join-Path $env:LOCALAPPDATA 'AgySidebarQuota'
$controller = Join-Path $installDir 'quota.mjs'
$launcher = Join-Path $installDir 'launch.vbs'
$statePath = Join-Path $installDir 'install.json'
$errorPath = Join-Path $installDir 'start-error.log'
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$runName = 'AgySidebarQuota'
$debugFlag = '--remote-debugging-port=0'
$wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$startMenu = [Environment]::GetFolderPath('Programs')
$startup = [Environment]::GetFolderPath('Startup')
$stableLink = Join-Path $startMenu 'Antigravity with Sidebar Quota.lnk'
$startupLink = Join-Path $startup 'Agy Sidebar Quota.lnk'
$shortcutDirs = @(
    [Environment]::GetFolderPath('DesktopDirectory'), $startMenu,
    (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar')
)
$shell = New-Object -ComObject WScript.Shell

function Read-QuotaState($Path) {
    if (Test-Path -LiteralPath $Path -PathType Leaf) {
        Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json
    }
}

function Get-QuotaWorker($ScriptPath) {
    $pattern = [regex]::Escape($ScriptPath)
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -match "(?:^|\s)`"?$pattern`"?\s*$" }
}

function Resolve-QuotaNode($Preferred) {
    $candidates = @(
        $Preferred
        (Join-Path $env:ProgramFiles 'nodejs\node.exe')
        (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
        (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
        (Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe')
    )
    foreach ($package in Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' -ErrorAction SilentlyContinue | Sort-Object Version -Descending) {
        if ($package.InstallLocation) { $candidates += Join-Path $package.InstallLocation 'dependencies\node\bin\node.exe' }
    }
    foreach ($candidate in $candidates | Where-Object { $_ } | Select-Object -Unique) {
        if (!(Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
        try { $version = & $candidate --version } catch { continue }
        if ($LASTEXITCODE -eq 0 -and $version -match '^v(\d+)\.(\d+)\.' -and
            ([int]$Matches[1] -gt 22 -or ([int]$Matches[1] -eq 22 -and [int]$Matches[2] -ge 13))) {
            return (Resolve-Path -LiteralPath $candidate).ProviderPath
        }
    }
    throw 'Sidebar Quota needs Node.js 22.13 or newer. Install Node.js or pass its path to manage.ps1 -NodePath.'
}

function Repair-AppShortcuts($App, $State) {
    $entries = @{}
    foreach ($entry in $State.Shortcuts) {
        if ($entry -and $entry.Path) { $entries[$entry.Path] = $entry }
    }
    foreach ($directory in $shortcutDirs) {
        if (!$directory -or !(Test-Path -LiteralPath $directory -PathType Container)) { continue }
        foreach ($file in Get-ChildItem -LiteralPath $directory -Filter '*.lnk' -File) {
            $shortcut = $shell.CreateShortcut($file.FullName)
            if ($shortcut.TargetPath -ne $App -or $shortcut.Arguments -match '(?:^|\s)--remote-debugging-port(?:=|\s|$)') { continue }
            $original = $shortcut.Arguments
            $shortcut.Arguments = ("$original $debugFlag").Trim()
            $shortcut.Save()
            $entries[$file.FullName] = @{
                Path = $file.FullName; Target = $App; OriginalArguments = $original
                PatchedArguments = $shortcut.Arguments; Created = $false
            }
        }
    }
    return @($entries.Values)
}

function Save-QuotaState($App, $PreferredNode, $Links) {
    $json = @{ AppPath = $App; NodePath = $PreferredNode; Shortcuts = @($Links | Where-Object { $_ }); ShortcutDirs = $shortcutDirs } |
        ConvertTo-Json -Depth 4
    $temporaryPath = "$statePath.$PID.tmp"
    try {
        [IO.File]::WriteAllText($temporaryPath, $json, [Text.UTF8Encoding]::new($false))
        if ([IO.File]::Exists($statePath)) {
            [IO.File]::Replace($temporaryPath, $statePath, [System.Management.Automation.Language.NullString]::Value)
        }
        else { [IO.File]::Move($temporaryPath, $statePath) }
    } finally {
        if ([IO.File]::Exists($temporaryPath)) { [IO.File]::Delete($temporaryPath) }
    }
}

function Set-QuotaShortcut($Path, $Arguments, $Icon) {
    $shortcut = $shell.CreateShortcut($Path)
    if ((Test-Path -LiteralPath $Path) -and ($shortcut.TargetPath -ne $wscript -or $shortcut.Arguments -ne $Arguments)) {
        throw "An unrelated shortcut already exists at $Path."
    }
    $shortcut.TargetPath = $wscript
    $shortcut.Arguments = $Arguments
    if ($Icon) { $shortcut.IconLocation = "$Icon,0" }
    $shortcut.Save()
}

function Remove-PreviousAutostart {
    $value = (Get-ItemProperty -LiteralPath $runKey -ErrorAction SilentlyContinue).$runName
    if ($value -eq ('wscript.exe //B //NoLogo "{0}"' -f (Join-Path $previousDir 'launch.vbs'))) {
        Remove-ItemProperty -LiteralPath $runKey -Name $runName
    }
}

$managedArguments = '//B //NoLogo "{0}"' -f $launcher
$mutex = [Threading.Mutex]::new($false, 'Local\AgySidebarQuota.Management')
$locked = $false
try {
    try { $locked = $mutex.WaitOne(12000) } catch [Threading.AbandonedMutexException] { $locked = $true }
    if (!$locked) { throw 'Another Sidebar Quota maintenance command is running.' }
    $state = Read-QuotaState $statePath
    $previous = Read-QuotaState (Join-Path $previousDir 'install.json')

    if ($Action -eq 'Uninstall') {
        Remove-PreviousAutostart
        foreach ($path in $startupLink, $stableLink) {
            if (!(Test-Path -LiteralPath $path)) { continue }
            $shortcut = $shell.CreateShortcut($path)
            if ($shortcut.TargetPath -eq $wscript -and $shortcut.Arguments -in @($managedArguments, "$managedArguments open")) {
                Remove-Item -LiteralPath $path
            }
        }
        foreach ($root in $installDir, $previousDir) {
            Get-QuotaWorker (Join-Path $root 'quota.mjs') | ForEach-Object { Stop-Process -Id $_.ProcessId }
        }
        $installedController = if (Test-Path -LiteralPath $controller) { $controller } else { Join-Path $previousDir 'quota.mjs' }
        if (Test-Path -LiteralPath $installedController) {
            try {
                $preferred = if ($state.NodePath) { $state.NodePath } else { $previous.NodePath }
                $node = Resolve-QuotaNode $preferred
                & $node $installedController --remove
            }
            catch { Write-Warning 'Close Antigravity to clear the widget from its current window.' }
        }
        foreach ($entry in @($state.Shortcuts) + @($previous.Shortcuts)) {
            if (!$entry -or !(Test-Path -LiteralPath $entry.Path)) { continue }
            $shortcut = $shell.CreateShortcut($entry.Path)
            if ($shortcut.TargetPath -ne $entry.Target -or $shortcut.Arguments -ne $entry.PatchedArguments) { continue }
            if ($entry.Created) { Remove-Item -LiteralPath $entry.Path }
            else { $shortcut.Arguments = $entry.OriginalArguments; $shortcut.Save() }
        }
        foreach ($root in $installDir, $previousDir) {
            foreach ($file in 'quota.mjs', 'sidebar.js', 'manage.ps1', 'launch.vbs', 'install.json', 'start-error.log') {
                $path = Join-Path $root $file
                if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path }
            }
        }
        Write-Output 'Sidebar quota uninstalled.'
        return
    }

    if ($Action -eq 'Status') {
        $node = Resolve-QuotaNode $state.NodePath
        & $node $controller --status
        exit $LASTEXITCODE
    }

    $app = @(
        $state.AppPath
        (Join-Path $env:LOCALAPPDATA 'Programs\antigravity\Antigravity.exe')
        (Join-Path $env:ProgramFiles 'Antigravity\Antigravity.exe')
    ) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
    if (!$app) { throw 'Antigravity for Windows was not found in its standard install locations.' }
    if ($Action -eq 'Repair') {
        if (!$state) { return }
        $links = Repair-AppShortcuts $app $state
        Save-QuotaState $app $state.NodePath $links
        return
    }

    if ($Action -eq 'Install') {
        if (!$NodePath) { $NodePath = $state.NodePath }
        if (!$NodePath) { $NodePath = $previous.NodePath }
        $node = Resolve-QuotaNode $NodePath
        New-Item -ItemType Directory -Path $installDir -Force | Out-Null
        foreach ($root in $installDir, $previousDir) {
            Get-QuotaWorker (Join-Path $root 'quota.mjs') | ForEach-Object { Stop-Process -Id $_.ProcessId }
        }
        Remove-PreviousAutostart
        if ($PSScriptRoot -ne $installDir) {
            foreach ($file in 'quota.mjs', 'sidebar.js', 'manage.ps1') {
                Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $installDir $file) -Force
            }
        }
        & $node $controller --remove
        $manager = Join-Path $installDir 'manage.ps1'
        $command = ('"{0}" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{1}" -Action Start' -f $powershell, $manager).Replace('"', '""')
        @('Set sh = CreateObject("WScript.Shell")', ('command = "{0}"' -f $command),
            'If WScript.Arguments.Count > 0 Then command = command & " -OpenAntigravity"',
            'sh.Run command, 0, False') | Set-Content -LiteralPath $launcher -Encoding Unicode
        if (!$state) { $state = $previous }
        $links = Repair-AppShortcuts $app $state
        Save-QuotaState $app $node $links
        Set-QuotaShortcut $startupLink $managedArguments $null
        Set-QuotaShortcut $stableLink "$managedArguments open" $app
    } else {
        if (!$state) { throw 'Sidebar Quota installation is missing. Run manage.ps1 -Action Install.' }
        $links = Repair-AppShortcuts $app $state
        Save-QuotaState $app $state.NodePath $links
    }

    if (!(Get-QuotaWorker $controller)) {
        if (!$node) { $node = Resolve-QuotaNode $state.NodePath }
        Start-Process -FilePath $node -ArgumentList ('"{0}"' -f $controller) -WindowStyle Hidden
    }
    if ($OpenAntigravity) { Start-Process -FilePath $app -ArgumentList $debugFlag }
    if (Test-Path -LiteralPath $errorPath) { Remove-Item -LiteralPath $errorPath }
    if ($Action -eq 'Install') { Write-Output "Sidebar quota installed in $installDir" }
} catch {
    if ($Action -eq 'Start' -and (Test-Path -LiteralPath $installDir)) {
        $_.Exception.Message | Set-Content -LiteralPath $errorPath -Encoding UTF8
    }
    throw
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
