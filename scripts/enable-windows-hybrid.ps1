<#
.SYNOPSIS
  Windows (Schannel) のクライアントで X25519_MLKEM768 を有効にし、最優先にする。

.DESCRIPTION
  対応する Schannel ビルド向けの任意の補助スクリプト。公式資料では ML-KEM グループは
  Windows Insider Preview で提供され、既定で無効とされている。必要なビルドと現在の提供状況は
  以下の公式資料を確認すること。本サンプルは Windows 実機では未検証。
  https://learn.microsoft.com/en-us/windows/win32/secauthn/tls-supported-groups-in-windows-11-24h2-and-later
  Optional helper for supported Schannel builds. Check the official build requirements above;
  availability is documented for Insider Preview, disabled by default. Not verified on Windows.
  グループ ポリシーの ECC Curve Order が構成されている場合はそちらが優先されるため、GPO で設定すること。
  このスクリプトは古典グループを無効化しない (OS 全体の通信に影響するため)。
  「必須」が必要なアプリは、アプリ側で接続後に鍵交換を確認する設計にする。

.EXAMPLE
  # 管理者権限の PowerShell で
  .\scripts\enable-windows-hybrid.ps1
#>
#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'

$name = 'X25519_MLKEM768'
$current = Get-TlsEccCurve
if ($current -notcontains $name) {
    # -Position 0 で最優先にしないと、ハイブリッドが選ばれないことがある
    Enable-TlsEccCurve -Name $name -Position 0
    Write-Host "Enabled $name at position 0"
} elseif ($current[0] -ne $name) {
    Disable-TlsEccCurve -Name $name
    Enable-TlsEccCurve -Name $name -Position 0
    Write-Host "Moved $name to position 0"
} else {
    Write-Host "$name is already enabled at position 0"
}

Write-Host "`nCurrent order:"
Get-TlsEccCurve | ForEach-Object -Begin { $i = 0 } -Process { '{0,2}: {1}' -f $i++, $_ }
Write-Host "`n設定を反映するには、対象アプリ (またはサービス) を再起動してください。"
