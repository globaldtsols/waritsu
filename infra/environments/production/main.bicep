// Production environment main template (docs/design.md §5 提案B・提案C)。
// 静的検証のみを前提とする（実 deploy は未実施・人間の承認が必要）。
//
// !!! DR-IAC-08: production 初回適用の前に 本番前アプリ改修 (a)〜(f) の実環境検証が完了していることが前提 !!!
//   (a)〜(d) は staging 初回適用前、(a)〜(f) は本番適用前（docs/design.md §7 DR-IAC 表・#159）。
//   実環境での検証は未実施（#159 で残課題管理）。検証なしにこのテンプレートを適用してはいけない。
//
// 環境分離（design.md §5）: staging とは resource group・ACA environment・PostgreSQL Server・
// Key Vault・user-assigned identity・IAM 権限で分ける。production は HA（ZoneRedundant）を有効化。
param environment string = 'production'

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
    retentionInDays: 180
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