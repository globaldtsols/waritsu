// App layer: Container Apps (app / worker) + internal environment (docs/design.md §5 提案B)。
// Q3=C (#154): internal Container Apps environment（infrastructureSubnetId 指定・ingress internal）。
// Q04「公開配置不可」: ingress は internal のみ。public 公開は別承認必須（NFR05 外部公開条件）。
// イメージは digest 昇格（contracts/resource-contract.json の image.promotion=digest）。
//   実環境の検証は未実施（DR-IAC-08: staging 適用前に (a)〜(d)、本番適用前に (a)〜(f)）。
param environment string

param location string

param appName string = 'waritsu'

param environmentSubnetId string

@description('ACA environment 名（internal）。')
param managedEnvironmentName string

param logAnalyticsCustomerId string

@description('runtime 用 DB 接続文字列。@secure() で受け取り、実運用では Key Vault 参照のみ（NFR01-IaC-02）。')
@secure()
param databaseUrl string

@description('app / worker 共通のコンテナイメージ参照。contracts の通り digest 昇格（<registry>/<repo>:<tag>@sha256:<digest>）。')
param containerImage string

param appScaleMin int = 0
param appScaleMax int = 2
param workerScaleMin int = 0
param workerScaleMax int = 1

param tags object = {}

var namePrefix = '${appName}-${environment}'

resource managedEnvironment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: managedEnvironmentName
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logAnalyticsCustomerId
      }
    }
    // internal のみ: VNet に閉じ、外部公開経路を作らない（Q04）。
    // 内部 VNet 統合は vnetConfiguration（internal: true）で表現する。
    vnetConfiguration: {
      internal: true
      infrastructureSubnetId: environmentSubnetId
    }
    zoneRedundant: false
  }
}

// --- web app ---
resource app 'Microsoft.App/containerApps@2024-03-01' = {
  name: '${namePrefix}-app'
  location: location
  tags: tags
  properties: {
    managedEnvironmentId: managedEnvironment.id
    configuration: {
      ingress: {
        // Q04: internal のみ。外部公開は別承認（NFR05）。
        external: false
        targetPort: 3000
        transport: 'auto'
      }
      secrets: [
        {
          name: 'database-url'
          // 実運用では Key Vault 参照 secret（environment 層が @secure() 値を渡す）。
          keyVaultUrl: databaseUrl
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'web'
          // digest 昇格のみ（タグの再ビルドで昇格しない・contracts/resource-contract.json）。
          image: containerImage
          env: [
            {
              name: 'DATABASE_URL_SECRET_REF'
              secretRef: 'database-url'
            }
          ]
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
        }
      ]
      scale: {
        minReplicas: appScaleMin
        maxReplicas: appScaleMax
      }
    }
  }
}

// --- worker ---
resource worker 'Microsoft.App/containerApps@2024-03-01' = {
  name: '${namePrefix}-worker'
  location: location
  tags: tags
  properties: {
    managedEnvironmentId: managedEnvironment.id
    configuration: {
      // worker は ingress を持たない（公開面を作らない）。
      secrets: [
        {
          name: 'database-url'
          keyVaultUrl: databaseUrl
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'worker'
          image: containerImage
          env: [
            {
              name: 'DATABASE_URL_SECRET_REF'
              secretRef: 'database-url'
            }
          ]
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
        }
      ]
      scale: {
        minReplicas: workerScaleMin
        maxReplicas: workerScaleMax
      }
    }
  }
}

output managedEnvironmentId string = managedEnvironment.id
output managedEnvironmentName string = managedEnvironment.name
output appId string = app.id
output workerId string = worker.id