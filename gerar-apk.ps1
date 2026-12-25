# Gera o APK assinado do Escala. Uso: .\gerar-apk.ps1 [-Api https://endereco-da-api]
# Sem -Api, o app sai sem a tela de conta e guarda tudo só no celular.
param([string]$Api = '')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$env:JAVA_HOME = (Get-ChildItem 'C:\Android\jdk17' -Directory | Select-Object -First 1).FullName
$env:ANDROID_HOME = 'C:\Android\Sdk'
$env:NODE_ENV = 'production'
$env:EXPO_PUBLIC_API_URL = $Api

# A chave assina toda atualização. Se ela se perder, o Android não aceita mais atualizar o app já instalado.
$chave = 'C:\Projetos\escala-chave'
$p = @{}
Get-Content "$chave\chave.properties" | ForEach-Object { $k, $v = $_ -split '=', 2; $p[$k] = $v }
[Environment]::SetEnvironmentVariable('ORG_GRADLE_PROJECT_android.injected.signing.store.file', "$chave\$($p.arquivo)")
[Environment]::SetEnvironmentVariable('ORG_GRADLE_PROJECT_android.injected.signing.store.password', $p.senha)
[Environment]::SetEnvironmentVariable('ORG_GRADLE_PROJECT_android.injected.signing.key.alias', $p.apelido)
[Environment]::SetEnvironmentVariable('ORG_GRADLE_PROJECT_android.injected.signing.key.password', $p.senha)

npx expo prebuild --platform android --no-install --clean
if ($LASTEXITCODE) { exit 1 }
# Só os processadores de celular de verdade; nada de baixar outro Java sozinho.
& .\android\gradlew.bat -p android -I "$PSScriptRoot\caminhos-curtos.gradle" app:assembleRelease '-PreactNativeArchitectures=arm64-v8a,armeabi-v7a' '-Porg.gradle.java.installations.auto-download=false' '-Dorg.gradle.jvmargs=-Xmx4g -XX:MaxMetaspaceSize=1g' --build-cache --console=plain
if ($LASTEXITCODE) { exit 1 }
$versao = (Get-Content app.json -Raw -Encoding UTF8 | ConvertFrom-Json).expo.version
Copy-Item android\app\build\outputs\apk\release\app-release.apk "Escala-$versao.apk" -Force
Write-Host "Pronto: Escala-$versao.apk"
