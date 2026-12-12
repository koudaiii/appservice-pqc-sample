// =============================================================================
// App Service の受信 TLS を PQ 化に合わせて固めるベースライン
//
// ハイブリッド鍵交換 (X25519MLKEM768) 自体はプラットフォーム管理で、ここに設定項目はない。
// このテンプレートが行うのは、PQ 化できない経路を減らす周辺設定だけ:
//   - 最小 TLS 1.3 (アプリ / SCM の両方)。TLS 1.2 にはハイブリッド鍵交換がない
//   - HTTPS のみ、FTP/FTPS 無効
//   - エンドツーエンド TLS (フロントエンド〜ワーカー間の暗号化。ただし PQ 化の対象外)
// =============================================================================
@description('リソース名のプレフィックス')
param namePrefix string = 'pqcapp'

@description('リージョン')
param location string = resourceGroup().location

@description('App Service プランの SKU。エンドツーエンド TLS は Basic 以上')
@allowed(['B1', 'S1', 'P0v3', 'P1v3'])
param skuName string = 'B1'

@description('最小 TLS バージョン。1.2 を許すとハイブリッド非対応の経路が残る')
@allowed(['1.2', '1.3'])
param minTlsVersion string = '1.3'

@description('シミュレーターを公開する origin（パスなし）。空文字列は CORS 無効')
param allowedOrigin string = ''

var suffix = uniqueString(resourceGroup().id)

resource plan 'Microsoft.Web/serverfarms@2024-11-01' = {
  name: '${namePrefix}-plan-${suffix}'
  location: location
  kind: 'linux'
  sku: { name: skuName }
  properties: { reserved: true }
}

resource site 'Microsoft.Web/sites@2024-11-01' = {
  name: '${namePrefix}-${suffix}'
  location: location
  kind: 'app,linux'
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    endToEndEncryptionEnabled: true
    siteConfig: {
      linuxFxVersion: 'NODE|22-lts'
      appCommandLine: 'node backend/server.mjs'
      appSettings: [
        { name: 'ALLOWED_ORIGIN', value: allowedOrigin }
        { name: 'SCM_DO_BUILD_DURING_DEPLOYMENT', value: 'false' }
      ]
      minTlsVersion: minTlsVersion
      scmMinTlsVersion: minTlsVersion
      ftpsState: 'Disabled'
      http20Enabled: true
      alwaysOn: skuName != 'B1'
    }
  }
}

output appHostName string = site.properties.defaultHostName
output appName string = site.name
output scmHostName string = replace(site.properties.defaultHostName, '.azurewebsites.net', '.scm.azurewebsites.net')
output verifyCommand string = 'bash scripts/verify-pqc.sh --min-tls ${minTlsVersion} --host ${site.properties.defaultHostName}'
