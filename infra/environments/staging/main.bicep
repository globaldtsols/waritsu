// Staging environment main template (docs/design.md §5 提案B・提案C)。
// 静的検証のみを前提とする（What-If 実行・実 deploy は未実施・人間の承認が必要）。
// staging 初回適用の前提: DR-IAC-08 に基づき (a)〜(d) の実環境検証が済んでいること（未検証・#159）。
param environment string = 'staging'

param location string = resourceGroup().location

param appName string = 'waritsu'

param databaseServerName string

@secure()
param databaseAdministratorPassword string

@description('runtime 用 DB 接続文字列（Key Vault 参照値を渡す。平文をリポジトリに置かない）。')
@secure()
param databaseUrl string

@description('ACA コンテナイメージ（digest 昇格: <registry>/<repo>:<tag>@sha256:<digest>）。')
param containerImage string

param logAnalyticsWorkspaceName string

param keyVaultName string

param tags object = {
  managedBy: 'bicep'
  milestone: '2-G4-iac'
}

// --- naming validation (contracts/resource-contract.json) ---
// Key Vault 名は 3-24 文字・小文字英数・ハイフンのみ。
module naming '../../modules/naming.bicep' = {
  name: 'naming-check'
  params: {
    product: appName
    environment: environment
    resourceName: keyVaultName
    maxLength: 24
  }
}

module network '../../layers/network.bicep' = {
  name: 'network-layer'
  params: {
    environment: environment
    location: location
    appName: appName
    tags: tags
  }
}

module observability '../../layers/observability.bicep' = {
  name: 'observability-layer'
  params: {
    environment: environment
    location: location
    appName: appName
    workspaceName: logAnalyticsWorkspaceName
    tags: tags
  }
}

module data '../../layers/data.bicep' = {
  name: 'data-layer'
  params: {
    environment: environment
    location: location
    appName: appName
    serverName: databaseServerName
    administratorLogin: 'pgadmin'
    administratorLoginPassword: databaseAdministratorPassword
    privateEndpointSubnetId: network.outputs.appEnvironmentSubnetId
    tags: tags
  }
}

module app '../../layers/app.bicep' = {
  name: 'app-layer'
  params: {
    environment: environment
    location: location
    appName: appName
    environmentSubnetId: network.outputs.appEnvironmentSubnetId
    managedEnvironmentName: '${appName}-${environment}-env'
    logAnalyticsCustomerId: observability.outputs.logAnalyticsCustomerId
    databaseUrl: databaseUrl
    containerImage: containerImage
    tags: tags
  }
}

output resourcePrefix string = '${appName}-${environment}'
output vnetId string = network.outputs.vnetId
output databaseServerName string = data.outputs.serverName
output managedEnvironmentId string = app.outputs.managedEnvironmentId