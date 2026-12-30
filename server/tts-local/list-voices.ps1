$ErrorActionPreference = "Stop"
try {
  Add-Type -AssemblyName System.Speech
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $voices = @($s.GetInstalledVoices() | Where-Object { $_.Enabled })
  $pick = $voices | Where-Object { $_.VoiceInfo.Culture.Name -like 'zh-*' } | Select-Object -First 1
  if (-not $pick) { $pick = $voices | Select-Object -First 1 }
  if ($pick) {
    $out = @{
      name = $pick.VoiceInfo.Name
      culture = $pick.VoiceInfo.Culture.Name
      zh = [bool]($pick.VoiceInfo.Culture.Name -like 'zh-*')
    }
    $out | ConvertTo-Json -Compress
  } else {
    '{}'
  }
  $s.Dispose()
} catch {
  '{}'
}
