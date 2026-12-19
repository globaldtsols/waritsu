// Naming convention validation module (contracts/resource-contract.json の naming.rules)。
// リソース名は <product>-<env>-<resource> 形式。小文字英数とハイフンのみ。
// 検証のみを担うモジュール（リソースを生成しない）。
// 実装方式: regex 関数（matches）は ARM に存在しないため、Bicep 側では
//   環境・長さの検証だけを行い、文字種（小文字英数・ハイフン）の検証は
//   scripts/iac-check.ts（test:iac）が contracts と照合して実施する。
// 検証失敗時は空文字を返し、呼び出し側 main.bicep の deployment を失敗させる。
param product string

@description('staging / production のいずれか。')
param environment string

param resourceName string

@description('リソース種別ごとの上限（Key Vault=24, 汎用=63）。')
param maxLength int = 63

var allowedEnvironments = ['staging', 'production']

var fullName = '${product}-${environment}-${resourceName}'

var environmentValid = sys.contains(allowedEnvironments, environment)
var lengthValid = sys.length(fullName) <= maxLength

var namingValid = environmentValid && lengthValid

output validatedName string = namingValid ? fullName : ''
output isValid bool = namingValid
