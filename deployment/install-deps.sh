#!/usr/bin/env bash
set -euo pipefail
# Instala pacotes apenas quando executado explicitamente pelo administrador.
sudo apt-get update
sudo apt-get install -y mosquitto mosquitto-clients nodejs npm
major=$(node -p 'Number(process.versions.node.split(".")[0])')
if [ "$major" -ne 24 ]; then
  printf '\nNode.js 24 LTS é necessário; a versão instalada é %s. Instale Node.js 24 LTS pelo método aprovado para seu Raspberry Pi OS e execute npm ci.\n' "$(node --version)" >&2
  exit 1
fi
printf '\nDependências disponíveis. No diretório do projeto, execute npm ci --omit=dev.\n'
