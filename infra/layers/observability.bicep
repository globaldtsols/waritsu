// Observability layer: Log Analytics workspace (docs/design.md §5 提案B)。
// アラート設計・監視項目は #160（設計のみ・実Azure検証は未実施）。
param environment string

param location string

param appName string = 'waritsu'

@description('Log Analytics ワークスペース名（未指定時は <appName>-<env>-logs）。')
param workspaceName string = ''

param retentionInDays int = 90

param tags object = {}

var namePrefix = '${appName}-${environment}'

resource workspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: empty(workspaceName) ? '${namePrefix}-logs' : workspaceName
  location: location
  tags: tags
  properties: {
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: retentionInDays
    publicNetworkAccessForIngestion: 'Enabled'
    publicNetworkAccessForQuery: 'Enabled'
  }
}

output workspaceId string = workspace.id
output workspaceName string = workspace.name
output logAnalyticsCustomerId string = workspace.properties.customerId