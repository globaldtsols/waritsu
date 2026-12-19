// Data layer: PostgreSQL Flexible Server (docs/design.md §5 提案B)。
// 公開しない: publicNetworkAccess=Disabled（VNet 内の private endpoint 経由のみ）。
// runtime/DDL role 分離（#159(c)）: DATABASE_URL は runtime 用、DATABASE_URL_DDL は migration 専用。
// migration 実行は CI の DDL 分離チェック（scripts/check-ddl-separation と npm run test:ddl）が担保する。
param environment string

param location string

param appName string = 'waritsu'

@description('PostgreSQL Flexible Server 名（小文字英数・ハイフン）。')
param serverName string

param skuName string = 'Standard_D2ds_v5'
param skuTier string = 'General_Purpose'
param storageSizeGb int = 128
param version string = '16'

param administratorLogin string = 'pgadmin'

@description('管理者パスワード。@secure() で受け取り、実運用では Key Vault 参照のみを渡す（平文を IaC に残さない・NFR01-IaC-02）。')
@secure()
param administratorLoginPassword string

@description('VNet サブネット ID（private endpoint 用・snet-acca）。')
param privateEndpointSubnetId string

param tags object = {}

var namePrefix = '${appName}-${environment}'

resource postgresServer 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: serverName
  location: location
  tags: tags
  sku: {
    name: skuName
    tier: skuTier
  }
  properties: {
    version: version
    administratorLogin: administratorLogin
    administratorLoginPassword: administratorLoginPassword
    storage: {
      storageSizeGB: storageSizeGb
    }
    // Q04: 公開しない。VNet ルール + private endpoint のみ。
    createMode: 'Default'
    availabilityZone: environment == 'production' ? '1' : null
    highAvailability: environment == 'production' ? {
      mode: 'ZoneRedundant'
      standbyAvailabilityZone: '2'
    } : null
    maintenanceWindow: {
      dayOfWeek: 7
      startHour: 17
    }
  }
}

resource postgresConfig 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: postgresServer
  name: 'connection_pooling'
  properties: {
    value: 'on'
  }
}

// VNet 内 private endpoint（Q04: 公開しない）。
// postgresqlServer groupIds は "postgresqlServer"（固定値）。
resource postgresPrivateEndpoint 'Microsoft.Network/privateEndpoints@2024-01-01' = {
  name: '${namePrefix}-pg-pe'
  location: location
  tags: tags
  properties: {
    subnet: {
      id: privateEndpointSubnetId
    }
    privateLinkServiceConnections: [
      {
        name: 'postgres-link'
        properties: {
          privateLinkServiceId: postgresServer.id
          groupIds: [
            'postgresqlServer'
          ]
        }
      }
    ]
  }
}

output serverId string = postgresServer.id
output serverName string = postgresServer.name
output fullyQualifiedDomainName string = postgresServer.properties.fullyQualifiedDomainName
output privateEndpointId string = postgresPrivateEndpoint.id