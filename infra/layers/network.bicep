// Shared network layer (docs/design.md §5 提案B)。
// Q3=C (#154): private-only Application Gateway WAF_v2 → internal load balancer → internal ACA environment。
// Azure Front Door は不採用（Q04「公開配置不可」と矛盾するため #157 で確定）。
// このレイヤは公開エンドポイントを一切作らない:
//   - public IP リソースを生成しない（App Gateway frontend・内部 LB frontend は private IP のみ）
//   - App Gateway は WAF_v2・内部 VNet 配置
//   - ACA 用サブネットは Microsoft.App/environments へ委譲（internal environment 専用）
param environment string

param location string

param appName string = 'waritsu'

param vnetAddressPrefix string = '10.42.0.0/16'
@description('App Gateway 用サブネット（/24 以上が必要）。')
param appGatewaySubnetPrefix string = '10.42.1.0/24'
@description('内部ロードバランサ（Backend Pool）用サブネット。')
param loadBalancerSubnetPrefix string = '10.42.2.0/24'
@description('ACA 用サブネット（Microsoft.App/environments へ委譲・internal environment 専用）。')
param appEnvironmentSubnetPrefix string = '10.42.3.0/24'

param appGatewaySkuName string = 'WAF_v2'
param appGatewayCapacity int = 1

param tags object = {}

var namePrefix = '${appName}-${environment}'

// --- VNet (private-only) ---
resource vnet 'Microsoft.Network/virtualNetworks@2024-01-01' = {
  name: '${namePrefix}-vnet'
  location: location
  tags: tags
  properties: {
    addressSpace: {
      addressPrefixes: [
        vnetAddressPrefix
      ]
    }
    subnets: [
      {
        name: 'snet-appgw'
        properties: {
          addressPrefix: appGatewaySubnetPrefix
          privateEndpointNetworkPolicies: 'Disabled'
        }
      }
      {
        name: 'snet-internal-lb'
        properties: {
          addressPrefix: loadBalancerSubnetPrefix
        }
      }
      {
        name: 'snet-acca'
        properties: {
          addressPrefix: appEnvironmentSubnetPrefix
          delegations: [
            {
              name: 'delegation-app-environments'
              properties: {
                serviceName: 'Microsoft.App/environments'
              }
            }
          ]
        }
      }
    ]
  }
}

// --- Internal load balancer (backend path for App Gateway → internal ACA environment) ---
resource internalLb 'Microsoft.Network/loadBalancers@2024-05-01' = {
  name: '${namePrefix}-ilb'
  location: location
  tags: tags
  properties: {
    frontendIPConfigurations: [
      {
        name: 'fe-internal'
        properties: {
          // 内部 LB: private IP のみ。publicIPaddress は指定しない（Q04）。
          privateIPAllocationMethod: 'Static'
          privateIPAddress: '10.42.2.4'
          subnet: {
            id: '${vnet.id}/subnets/snet-internal-lb'
          }
        }
      }
    ]
    // Backend pool は App Gateway 経由の ACA 到達用（Q04: internal のみ）。
    backendAddressPools: [
      {
        name: 'pool-aca-internal'
      }
    ]
  }
}

// --- Application Gateway WAF_v2 (private-only frontend) ---
// frontendIPConfigurations に publicIPaddress を持たせない = 公開エンドポイントを生成しない。
// backend/listener/ルーティングの実体は layers/app.bicep（環境別 ACA 構成）と一体で運用する。
resource appGateway 'Microsoft.Network/applicationGateways@2024-01-01' = {
  name: '${namePrefix}-appgw'
  location: location
  tags: tags
  sku: {
    name: appGatewaySkuName
    tier: 'WAF_v2'
    capacity: appGatewayCapacity
  }
  properties: {
    gatewayIPConfigurations: [
      {
        name: 'gwip'
        properties: {
          subnet: {
            id: '${vnet.id}/subnets/snet-appgw'
          }
        }
      }
    ]
    frontendIPConfigurations: [
      {
        name: 'fe-private'
        properties: {
          // private frontend のみ（publicIPaddress 参照なし）。
          privateIPAllocationMethod: 'Dynamic'
          subnet: {
            id: '${vnet.id}/subnets/snet-appgw'
          }
        }
      }
    ]
    frontendPorts: [
      {
        name: 'port-443'
        properties: {
          port: 443
        }
      }
    ]
    backendAddressPools: [
      {
        name: 'pool-aca-internal'
        // internal ACA environment の backend 実体は layers/app.bicep が
        // 同一 VNet 内の環境別リソースとして構成する（このレイヤは pool の枠のみ定義）。
      }
    ]
    sslProfiles: [
      {
        // TLS 1.2 以上の SSL ポリシー。証明書は Key Vault 経由で運用時に追加する（T10/#160 設計・実環境検証未実施）。
        name: 'tls12-policy'
        properties: {
          sslPolicy: {
            policyType: 'Predefined'
            policyName: 'TLSv1_2'
            minProtocolVersion: 'TLSv1_2'
          }
        }
      }
    ]
  }
}

output vnetId string = vnet.id
output vnetName string = vnet.name
output appGatewaySubnetId string = '${vnet.id}/subnets/snet-appgw'
output loadBalancerSubnetId string = '${vnet.id}/subnets/snet-internal-lb'
output appEnvironmentSubnetId string = '${vnet.id}/subnets/snet-acca'
output internalLbId string = internalLb.id
output appGatewayId string = appGateway.id
