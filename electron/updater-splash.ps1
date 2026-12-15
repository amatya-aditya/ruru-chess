param(
  [Parameter(Mandatory = $true)]
  [string]$ConfigPath
)

$ErrorActionPreference = 'Stop'

function Get-SafeText {
  param($Obj, [string]$Name, [string]$Fallback)
  if ($null -ne $Obj -and $null -ne $Obj.PSObject.Properties[$Name]) {
    $v = [string]$Obj.$Name
    if ($v -and $v.Trim().Length -gt 0) { return $v }
  }
  return $Fallback
}

function Test-InTempDir {
  param([string]$FilePath)
  if (-not $FilePath) { return $false }
  try {
    $tempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd('\') + '\'
    $full = [System.IO.Path]::GetFullPath($FilePath)
    return $full.StartsWith($tempRoot, [System.StringComparison]::OrdinalIgnoreCase)
  } catch {
    return $false
  }
}

function Remove-TempFileSafe {
  param([string]$FilePath)
  if (Test-InTempDir $FilePath) {
    try {
      if (Test-Path -LiteralPath $FilePath) {
        [System.IO.File]::Delete($FilePath)
      }
    } catch {
      # best-effort cleanup
    }
  }
}

function Invoke-FallbackInstaller {
  param($Cfg)
  if ($null -eq $Cfg -or $Cfg.dryRun -eq $true) { return }
  $inst = [string]$Cfg.installer
  if ($inst -and (Test-Path -LiteralPath $inst)) {
    try {
      Start-Process -FilePath $inst -ArgumentList '/SILENT', '/CLOSEAPPLICATIONS', '/SUPPRESSMSGBOXES', '/NORESTART' -WindowStyle Hidden
    } catch {
      try { Start-Process -FilePath $inst } catch { }
    }
  }
}

$cfg = $null
$iconPath = ''
$scriptPath = $PSCommandPath

try {
  if (-not (Test-Path -LiteralPath $ConfigPath)) {
    exit 1
  }
  $raw = [System.IO.File]::ReadAllText($ConfigPath, [System.Text.Encoding]::UTF8)
  $cfg = $raw | ConvertFrom-Json
  if ($null -eq $cfg) { exit 1 }

  $dryRun = ($cfg.dryRun -eq $true)
  $parentPid = 0
  if ($null -ne $cfg.parentPid) { $parentPid = [int]$cfg.parentPid }
  $installer = Get-SafeText $cfg 'installer' ''
  $relaunchExe = Get-SafeText $cfg 'relaunchExe' ''
  $iconPath = Get-SafeText $cfg 'icon' ''
  $version = Get-SafeText $cfg 'version' ''
  $installerArgs = @()
  if ($null -ne $cfg.installerArgs) {
    foreach ($a in $cfg.installerArgs) {
      if ($null -ne $a -and ([string]$a).Length -gt 0) {
        $installerArgs += [string]$a
      }
    }
  }
  if ($installerArgs.Count -eq 0) {
    $installerArgs = @('/VERYSILENT', '/CLOSEAPPLICATIONS', '/SUPPRESSMSGBOXES', '/NORESTART', '/NORELAUNCH')
  }

  $lbl = $cfg.labels
  $lblTitle = Get-SafeText $lbl 'title' 'Updating Ruru Chess'
  $lblPreparing = Get-SafeText $lbl 'preparing' 'Preparing update...'
  $lblInstalling = Get-SafeText $lbl 'installing' 'Installing update...'
  $lblFinishing = Get-SafeText $lbl 'finishing' 'Finishing installation...'
  $lblLaunching = Get-SafeText $lbl 'launching' 'Starting Ruru Chess...'
  $lblError = Get-SafeText $lbl 'error' 'The update could not be completed.'
  $lblClose = Get-SafeText $lbl 'close' 'Close'

  $uiReady = $false
  try {
    Add-Type -AssemblyName PresentationFramework
    Add-Type -AssemblyName PresentationCore
    Add-Type -AssemblyName WindowsBase

    [xml]$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Ruru Chess"
        Width="460"
        Height="240"
        WindowStyle="None"
        AllowsTransparency="True"
        Background="Transparent"
        WindowStartupLocation="CenterScreen"
        Topmost="True"
        ResizeMode="NoResize"
        ShowInTaskbar="True">
  <Border Name="Card"
          Margin="15"
          Width="430"
          Height="210"
          CornerRadius="14"
          Background="#141a17"
          BorderBrush="#77c8a24e"
          BorderThickness="1.2">
    <Border.Effect>
      <DropShadowEffect BlurRadius="20" ShadowDepth="6" Opacity="0.55" Color="#000000" />
    </Border.Effect>
    <Grid Margin="24,22,24,20">
      <Grid.RowDefinitions>
        <RowDefinition Height="Auto" />
        <RowDefinition Height="*" />
        <RowDefinition Height="Auto" />
        <RowDefinition Height="Auto" />
        <RowDefinition Height="Auto" />
      </Grid.RowDefinitions>

      <Grid Grid.Row="0">
        <Grid.ColumnDefinitions>
          <ColumnDefinition Width="Auto" />
          <ColumnDefinition Width="*" />
          <ColumnDefinition Width="Auto" />
        </Grid.ColumnDefinitions>
        <Border Grid.Column="0"
                Width="44"
                Height="44"
                CornerRadius="10"
                Background="#1c2621"
                BorderBrush="#44c8a24e"
                BorderThickness="1">
          <Image Name="LogoImg"
                 Width="34"
                 Height="34"
                 Stretch="Uniform"
                 RenderOptions.BitmapScalingMode="HighQuality" />
        </Border>
        <StackPanel Grid.Column="1" Margin="13,0,8,0" VerticalAlignment="Center">
          <TextBlock Text="Ruru Chess"
                     FontFamily="Segoe UI"
                     FontSize="17"
                     FontWeight="SemiBold"
                     Foreground="#f4f6f5" />
          <TextBlock Name="SubtitleText"
                     FontFamily="Segoe UI"
                     FontSize="11.5"
                     Foreground="#97a69f"
                     Margin="0,2,0,0"
                     TextTrimming="CharacterEllipsis" />
        </StackPanel>
        <Border Grid.Column="2"
                Name="VerBadge"
                CornerRadius="999"
                Background="#24c8a24e"
                BorderBrush="#88d4af37"
                BorderThickness="1"
                Padding="10,3"
                VerticalAlignment="Center">
          <TextBlock Name="VerText"
                     FontFamily="Segoe UI"
                     FontSize="11.5"
                     FontWeight="SemiBold"
                     Foreground="#ebd07b" />
        </Border>
      </Grid>

      <Grid Grid.Row="2" Margin="0,0,0,8">
        <Grid.ColumnDefinitions>
          <ColumnDefinition Width="*" />
          <ColumnDefinition Width="Auto" />
        </Grid.ColumnDefinitions>
        <TextBlock Name="StatusText"
                   Grid.Column="0"
                   FontFamily="Segoe UI"
                   FontSize="13"
                   Foreground="#e2e8e5"
                   TextTrimming="CharacterEllipsis" />
        <TextBlock Name="PctText"
                   Grid.Column="1"
                   Margin="10,0,0,0"
                   FontFamily="Segoe UI"
                   FontSize="13"
                   FontWeight="SemiBold"
                   Foreground="#e4c265" />
      </Grid>

      <Border Name="BarTrack"
              Grid.Row="3"
              Height="8"
              CornerRadius="4"
              Background="#242e29"
              ClipToBounds="True">
        <Border Name="BarFill"
                HorizontalAlignment="Left"
                Height="8"
                Width="0"
                CornerRadius="4">
          <Border.Background>
            <LinearGradientBrush StartPoint="0,0" EndPoint="1,0">
              <GradientStop Color="#d4af37" Offset="0.0" />
              <GradientStop Color="#34d399" Offset="1.0" />
            </LinearGradientBrush>
          </Border.Background>
        </Border>
      </Border>

      <Grid Name="ErrPanel"
            Grid.Row="4"
            Margin="0,14,0,0"
            Visibility="Collapsed">
        <Grid.ColumnDefinitions>
          <ColumnDefinition Width="*" />
          <ColumnDefinition Width="Auto" />
        </Grid.ColumnDefinitions>
        <TextBlock Name="ErrText"
                   Grid.Column="0"
                   FontFamily="Segoe UI"
                   FontSize="11.5"
                   Foreground="#f87171"
                   TextWrapping="Wrap"
                   VerticalAlignment="Center" />
        <Button Name="CloseBtn"
                Grid.Column="1"
                Margin="10,0,0,0"
                Padding="14,5"
                FontFamily="Segoe UI"
                FontSize="12"
                Background="#242e29"
                Foreground="#f4f6f5"
                BorderBrush="#77c8a24e"
                BorderThickness="1"
                Cursor="Hand" />
      </Grid>
    </Grid>
  </Border>
</Window>
'@

    $reader = New-Object System.Xml.XmlNodeReader($xaml)
    $window = [Windows.Markup.XamlReader]::Load($reader)

    $card = $window.FindName('Card')
    $logoImg = $window.FindName('LogoImg')
    $subtitleText = $window.FindName('SubtitleText')
    $verBadge = $window.FindName('VerBadge')
    $verText = $window.FindName('VerText')
    $statusText = $window.FindName('StatusText')
    $pctText = $window.FindName('PctText')
    $barTrack = $window.FindName('BarTrack')
    $barFill = $window.FindName('BarFill')
    $errPanel = $window.FindName('ErrPanel')
    $errText = $window.FindName('ErrText')
    $closeBtn = $window.FindName('CloseBtn')

    $subtitleText.Text = $lblTitle
    if ($version) {
      $verText.Text = 'v' + $version
    } else {
      $verBadge.Visibility = [System.Windows.Visibility]::Collapsed
    }
    $statusText.Text = $lblPreparing
    $pctText.Text = '0%'
    $closeBtn.Content = $lblClose

    if ($iconPath -and (Test-Path -LiteralPath $iconPath)) {
      try {
        $imgBytes = [System.IO.File]::ReadAllBytes($iconPath)
        $ms = New-Object System.IO.MemoryStream(,$imgBytes)
        $bmp = New-Object System.Windows.Media.Imaging.BitmapImage
        $bmp.BeginInit()
        $bmp.CacheOption = [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad
        $bmp.StreamSource = $ms
        $bmp.EndInit()
        $bmp.Freeze()
        $ms.Dispose()
        $logoImg.Source = $bmp
        $window.Icon = $bmp
      } catch {
        # icon is optional
      }
    }

    $card.Add_MouseLeftButtonDown({
      try { $window.DragMove() } catch { }
    })

    $closeBtn.Add_Click({
      $window.Close()
    })

    $uiReady = $true
  } catch {
    $uiReady = $false
  }

  if (-not $uiReady) {
    Invoke-FallbackInstaller $cfg
    exit 0
  }

  $state = [hashtable]::Synchronized(@{
    stage = 'wait'
    pct = 0.0
    stageStart = [DateTime]::UtcNow
    instProc = $null
    relaunchProc = $null
  })

  $updateBar = {
    $p = [Math]::Max(0.0, [Math]::Min(100.0, [double]$state.pct))
    $tw = $barTrack.ActualWidth
    if ($tw -le 1.0) { $tw = 382.0 }
    $barFill.Width = ($tw * $p) / 100.0
    $pctText.Text = ([string][int][Math]::Round($p)) + '%'
  }

  $enterError = {
    param([string]$msg)
    $state.stage = 'error'
    $state.stageStart = [DateTime]::UtcNow
    $statusText.Text = $lblError
    $errText.Text = $msg
    $errPanel.Visibility = [System.Windows.Visibility]::Visible
    $barFill.Background = New-Object System.Windows.Media.SolidColorBrush([System.Windows.Media.Color]::FromRgb(248, 113, 113))
  }

  $timer = New-Object System.Windows.Threading.DispatcherTimer
  $timer.Interval = [TimeSpan]::FromMilliseconds(50)

  $timer.Add_Tick({
    $now = [DateTime]::UtcNow
    $elapsed = ($now - $state.stageStart).TotalSeconds

    if ($state.stage -eq 'wait') {
      $parentAlive = $false
      if (-not $dryRun -and $parentPid -gt 0) {
        try {
          $p = [System.Diagnostics.Process]::GetProcessById($parentPid)
          $parentAlive = -not $p.HasExited
        } catch {
          $parentAlive = $false
        }
      }
      if ($dryRun) {
        $state.pct = [Math]::Min(14.0, ($elapsed / 0.45) * 14.0)
        if ($elapsed -ge 0.45) {
          $state.pct = 14.0
          $state.stage = 'install'
          $state.stageStart = $now
          $statusText.Text = $lblInstalling
        }
      } else {
        $state.pct = [Math]::Min(14.0, $state.pct + 0.7)
        if ((-not $parentAlive -and $elapsed -ge 0.25) -or $elapsed -ge 15.0) {
          $state.pct = 14.0
          $state.stage = 'install'
          $state.stageStart = $now
          $statusText.Text = $lblInstalling
          if (-not $installer -or -not (Test-Path -LiteralPath $installer)) {
            & $enterError $lblError
          } else {
            try {
              $psi = New-Object System.Diagnostics.ProcessStartInfo
              $psi.FileName = $installer
              $psi.Arguments = ($installerArgs -join ' ')
              $psi.UseShellExecute = $false
              $psi.CreateNoWindow = $true
              try {
                $state.instProc = [System.Diagnostics.Process]::Start($psi)
              } catch {
                # e.g. Win32 error 740 (elevation required for per-machine Program Files install)
                $psiShell = New-Object System.Diagnostics.ProcessStartInfo
                $psiShell.FileName = $installer
                $psiShell.Arguments = ($installerArgs -join ' ')
                $psiShell.UseShellExecute = $true
                $psiShell.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
                $state.instProc = [System.Diagnostics.Process]::Start($psiShell)
              }
            } catch {
              & $enterError $lblError
            }
          }
        }
      }
      & $updateBar
      return
    }

    if ($state.stage -eq 'install') {
      if ($dryRun) {
        $t = [Math]::Min(1.0, $elapsed / 2.4)
        $state.pct = 14.0 + ($t * 76.0)
        if ($state.pct -ge 60.0) { $statusText.Text = $lblFinishing }
        if ($elapsed -ge 2.4) {
          $state.pct = 90.0
          $state.stage = 'launch'
          $state.stageStart = $now
          $statusText.Text = $lblLaunching
        }
      } else {
        $proc = $state.instProc
        if ($null -eq $proc) {
          & $enterError $lblError
        } elseif (-not $proc.HasExited) {
          $state.pct = $state.pct + ((88.0 - $state.pct) * 0.015)
          if ($state.pct -gt 88.0) { $state.pct = 88.0 }
          if ($state.pct -ge 60.0) { $statusText.Text = $lblFinishing }
        } else {
          $code = $proc.ExitCode
          try { $proc.Dispose() } catch { }
          $state.instProc = $null
          if ($code -eq 0) {
            $state.pct = [Math]::Max($state.pct, 90.0)
            $state.stage = 'launch'
            $state.stageStart = $now
            $statusText.Text = $lblLaunching
            if ($relaunchExe -and (Test-Path -LiteralPath $relaunchExe)) {
              try {
                $state.relaunchProc = Start-Process -FilePath $relaunchExe -PassThru
              } catch {
                $state.relaunchProc = $null
              }
            }
          } else {
            & $enterError ($lblError + ' (' + $code + ')')
          }
        }
      }
      & $updateBar
      return
    }

    if ($state.stage -eq 'launch') {
      if ($state.pct -lt 100.0) {
        $state.pct = [Math]::Min(100.0, $state.pct + 2.2)
      }
      & $updateBar
      if ($state.pct -ge 100.0) {
        if ($dryRun) {
          if ($elapsed -ge 0.55) {
            $timer.Stop()
            $window.Close()
          }
        } else {
          $readyToClose = ($elapsed -ge 3.0)
          if (-not $readyToClose -and $elapsed -ge 0.8) {
            $rp = $state.relaunchProc
            if ($null -eq $rp) {
              $readyToClose = $true
            } else {
              try {
                $rp.Refresh()
                if ($rp.HasExited -or $rp.MainWindowHandle -ne [IntPtr]::Zero) {
                  $readyToClose = $true
                }
              } catch {
                $readyToClose = $true
              }
            }
          }
          if ($readyToClose) {
            $timer.Stop()
            $window.Close()
          }
        }
      }
      return
    }

    if ($state.stage -eq 'error') {
      if ($elapsed -ge 12.0) {
        $timer.Stop()
        $window.Close()
      }
    }
  })

  $window.Add_ContentRendered({
    & $updateBar
    $timer.Start()
  })

  $window.Add_Closed({
    $timer.Stop()
  })

  [void]$window.ShowDialog()
  exit 0
} finally {
  Remove-TempFileSafe $ConfigPath
  Remove-TempFileSafe $iconPath
  Remove-TempFileSafe $scriptPath
}
