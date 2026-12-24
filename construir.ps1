# Compila a física para WebAssembly e o servidor para um executável nativo.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force build | Out-Null
blood build bolhas --target wasm32-unknown-unknown --emit cdylib -o web/bolhas.wasm
if ($LASTEXITCODE) { exit $LASTEXITCODE }
blood build pokedex.main -o build/pokedex.exe
exit $LASTEXITCODE
