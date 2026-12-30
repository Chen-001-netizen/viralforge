param(
  [Parameter(Mandatory = $true)][string]$TextFile,
  [Parameter(Mandatory = $true)][string]$OutFile,
  [int]$Rate = 1,
  [string]$Voice = ""
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voices = @($s.GetInstalledVoices() | Where-Object { $_.Enabled })
if ($Voice) {
  $pick = $voices | Where-Object { $_.VoiceInfo.Name -eq $Voice } | Select-Object -First 1
} else {
  $pick = $voices | Where-Object { $_.VoiceInfo.Culture.Name -like 'zh-*' } | Select-Object -First 1
}
if (-not $pick) { $pick = $voices | Select-Object -First 1 }
if (-not $pick) {
  [Console]::Error.WriteLine("No Windows speech voice is installed.")
  exit 2
}
$s.SelectVoice($pick.VoiceInfo.Name)
$s.Rate = [Math]::Max(-10, [Math]::Min(10, $Rate))
$text = Get-Content -LiteralPath $TextFile -Raw -Encoding UTF8
if (-not $text -or $text.Trim().Length -eq 0) {
  [Console]::Error.WriteLine("Empty text.")
  exit 3
}
$s.SetOutputToWaveFile($OutFile)
$s.Speak($text)
$s.Dispose()
Write-Output "OK"
