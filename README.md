# CircuitLab

Painel local para laboratórios de eletrônica: ESP32 e ESP32-S3 publicam componentes por MQTT; um Raspberry Pi reúne os dados e atualiza navegadores em tempo real. A interface é em português, responsiva e inclui tema claro/escuro, busca, filtros, LEDs e sensores. Não há nuvem, CDN, banco de dados ou autenticação de usuários. O controle remoto de LED é opcional e só aparece se o dispositivo o declarar.

## Arquitetura

```
ESP32 / ESP32-S3 / simulador <-- MQTT --> Mosquitto <-- MQTT --> Node.js + Express
                                                                    │ Socket.IO
                                                            navegador na rede local
```

O backend mantém uma visão em memória; metadados, presença e último snapshot são retidos pelo broker. O firmware envia estado inicial e após mudanças; heartbeat mantém a presença atualizada. O broker envia o Last Will quando um cliente cai. Após `STALE_MS` sem heartbeat/presença, o dispositivo é considerado offline. Ao reiniciar, o backend recebe mensagens retidas e os dispositivos se sincronizam novamente. Não há histórico de medições.

## Requisitos

- Node.js **24 LTS** e npm; Mosquitto 2.x com clientes MQTT.
- Para instalar dependências inicialmente: acesso à internet ou cópia prévia dos pacotes. Durante a operação normal, todos os recursos são locais e não há dependência da internet.
- Para hardware: Arduino IDE 2, pacote de placas **esp32 by Espressif Systems**, bibliotecas **PubSubClient** (Nick O'Leary) e **ArduinoJson 6.x** (Benoit Blanchon), ESP32/ESP32-S3 e rede Wi-Fi 2,4 GHz.

## Desenvolvimento local

Instale Node 24 LTS e Mosquitto pelo método apropriado ao seu sistema. Em Debian/Raspberry Pi OS, `deployment/install-deps.sh` instala os pacotes do repositório da distribuição; se este não fornecer Node 24, instale-o separadamente pelo método aprovado pelo administrador. O script só altera o sistema quando executado explicitamente.

```bash
cp .env.example .env
npm ci
# Em outro terminal, inicie o Mosquitto conforme sua instalação.
# Exemplo local temporário: mosquitto -p 1883
npm start
```

Acesse `http://localhost:3000` ou `http://IP_DO_SERVIDOR:3000` de outro dispositivo na mesma rede. `HOST=0.0.0.0` aceita conexões das interfaces locais; use `127.0.0.1` para acesso apenas local ou um IP específico para limitar a interface. Edite `.env` para porta, URL/credenciais do broker, tempo de expiração e timeout de comando. O arquivo `.env` não deve ser versionado. `npm ci --omit=dev` é suficiente para operação; `npm ci` instala também as dependências de teste.

### Simulador

Com o servidor e o broker ativos, em outro terminal:

```bash
npm run simulate
```

São criados três dispositivos em grupos diferentes, incluindo ESP32-S3, LED, botão e temperatura. O primeiro aceita controle remoto. No terminal do simulador, digite `list`, `led 1`, `button 2`, `off 1`, `on 1` ou `quit`; use índices 1–3. `off` interrompe a conexão e exercita o Last Will; `on` reconecta sem criar outro cartão. Temperaturas variam a cada 12 s e heartbeats são enviados a cada 15 s. Ctrl+C envia presença offline. O simulador usa `MQTT_URL`, `MQTT_USERNAME` e `MQTT_PASSWORD` do `.env` e implementa o mesmo protocolo dos dispositivos.

### Testes

```bash
npm test
```

Os testes integram MQTT, Socket.IO, backend e clientes usando um broker Aedes efêmero **somente para testes**; a implantação usa Mosquitto. Cobrem múltiplos dispositivos, estados isolados, comandos confirmados, desconexão/reconexão, cliente tardio, mensagens inválidas e recuperação de retidos. Não substituem testes com Mosquitto, Wi-Fi ou hardware reais.

## Raspberry Pi OS

1. Copie o projeto ao Pi e instale Node 24 e Mosquitto conforme acima. Execute `npm ci --omit=dev`, copie `.env.example` para `.env` e ajuste-o.
2. Para que placas de outras máquinas alcancem o broker, revise `deployment/mosquitto.conf`, limite `listener` ao IP LAN quando possível e copie-o para `/etc/mosquitto/conf.d/circuitlab.conf` com privilégios administrativos. O exemplo permite acesso anônimo apenas para demonstração em rede confiável. `sudo systemctl restart mosquitto` aplica a configuração; `sudo systemctl enable mosquitto` inicia no boot.
3. `hostname -I` lista os IPs do Pi. Use o IP correspondente à rede Wi-Fi dos dispositivos como `MQTT_HOST` nos sketches e abra `http://IP_DO_PI:3000` no navegador.
4. Inicie manualmente com `npm start` e pare com Ctrl+C. Para boot automático, instale o projeto em um diretório acessível ao usuário de serviço, ajuste `User`, `Group`, `WorkingDirectory`, `EnvironmentFile` e `ExecStart` em `deployment/circuitlab.service` (use `which node` para o caminho). Depois:

```bash
sudo cp deployment/circuitlab.service /etc/systemd/system/circuitlab.service
sudo systemctl daemon-reload
sudo systemctl enable --now circuitlab
sudo systemctl status circuitlab
sudo journalctl -u circuitlab -f
# parar/reiniciar: sudo systemctl stop circuitlab / sudo systemctl restart circuitlab
```

O serviço lê `.env`; proteja-o (`chmod 600 .env`) e garanta que o usuário do serviço consiga lê-lo. Não coloque credenciais no repositório ou em arquivos compartilhados.

### Redes

- **Wi-Fi existente:** conecte Pi, ESP32 e clientes à mesma rede 2,4 GHz/sub-rede. Desative isolamento de clientes (AP isolation) no roteador. Defina reserva DHCP para o Pi ou atualize o IP nos sketches quando mudar.
- **Pi como ponto de acesso:** somente se o hardware e o Raspberry Pi OS suportarem, um administrador pode criar explicitamente um hotspot com NetworkManager (`nmcli device wifi hotspot ...`), escolher SSID/senha e conferir DHCP e IP com `nmcli`/`hostname -I`. Conecte os clientes ao hotspot e use o IP da interface correspondente. O comando altera a rede e pode interromper acesso remoto; consulte a documentação da versão do sistema antes de executá-lo. O projeto **não** habilita AP nem altera rede automaticamente. Não é necessário acesso à internet.

Permita TCP 3000 (HTTP/Socket.IO) e 1883 (MQTT) **somente da sub-rede confiável** no firewall do Pi; mantenha outras origens bloqueadas. Confirme o IP/interface antes de alterar regras. Não configure port forwarding e nunca exponha o painel ou MQTT diretamente à internet.

### Autenticação MQTT local

Em rede compartilhada habilite autenticação no Mosquitto. Exemplo: `sudo mosquitto_passwd -c /etc/mosquitto/passwd circuitlab` (solicita a senha interativamente; `-c` sobrescreve o arquivo existente, use somente na criação). Configure `allow_anonymous false` e `password_file /etc/mosquitto/passwd` no arquivo do broker, reinicie-o e configure `MQTT_USERNAME` e `MQTT_PASSWORD` no `.env` e `MQTT_USER`/`MQTT_PASSWORD` em cada sketch. Defina permissões adequadas para o arquivo e não compartilhe os binários/firmwares contendo senhas. MQTT simples transmite credenciais e dados sem criptografia: use uma rede isolada; para maior segurança configure TLS e clientes compatíveis separadamente. Sem ACLs, qualquer cliente autenticado pode publicar como outro dispositivo.

## Arduino IDE e montagem

Abra o arquivo `.ino` dentro da pasta homônima em `firmware/`, selecione a placa e a porta, instale os pacotes acima e configure `WIFI_SSID`, `WIFI_PASSWORD`, `MQTT_HOST`, `MQTT_PORT`, `DEVICE_NAME`, `GROUP_NAME`, GPIOs e intervalos. `DEVICE_ID` vazio gera ID persistente a partir do MAC Wi-Fi; para ID manual use apenas letras ASCII, números, `_` e `-`, até 48 caracteres, único para cada placa. Não use `__proto__`, `constructor` ou `prototype`. Copie a pasta do sketch e renomeie tanto pasta quanto `.ino` para duplicar e ajustar grupos. A aplicação não limita a quantidade de dispositivos/grupos, embora memória e rede sejam finitas.

- `CircuitLab_ESP32`: ESP32, LED e botão, monitoramento sem controle remoto.
- `CircuitLab_ESP32S3`: exemplo separado do Grupo Beta para ESP32-S3, mesma função.
- `CircuitLab_Multi`: dois LEDs, botão e entrada analógica ADC com limiar de mudança.
- `CircuitLab_Remote`: LED que aceita comandos explícitos, além do botão físico.

**Pinagem é ilustrativa:** consulte o esquema da placa. LEDs integrados variam, podem ser invertidos, endereçáveis (ex. RGB/NeoPixel) ou inexistentes; os sketches assumem LED externo ativo em HIGH, em série com resistor apropriado, e botão entre GPIO e GND com `INPUT_PULLUP`. Nunca aplique tensão acima do limite de 3,3 V do ESP32. Evite pinos de boot/flash/USB, confira pinos válidos em sua placa e use ADC1 com Wi-Fi. No sketch múltiplo, conecte uma fonte analógica segura (por exemplo, potenciômetro entre 3,3 V e GND, cursor no ADC). O botão alterna o LED após debounce; no exemplo múltiplo alterna ambos. A telemetria analógica é amostrada no intervalo definido e publicada somente se a diferença atingir 20 unidades ADC. Inicialmente LED e botão são falsos. A ligação Wi-Fi/MQTT é retomada automaticamente; a tentativa de conexão da biblioteca MQTT pode bloquear brevemente.

Para adicionar componente, declare metadado com ID único no array `components`, adicione seu valor ao objeto `values` do snapshot e publique quando mudar. Use tipos `led`, `button`, `digital`, `analog`, `temperature`, `humidity` ou outro texto curto; valores aceitos são booleanos, números finitos ou textos. `unit` é opcional. Somente LEDs booleanos explicitamente `controllable: true` recebem controle neste MVP. Nunca publique GPIOs arbitrários como comandos.

## Protocolo MQTT v1

Raiz: `circuitlab/v1/devices/<id>/`. ID e IDs de componentes são ASCII `[A-Za-z0-9_-]`, 1–48 caracteres; os nomes reservados citados acima são rejeitados. JSON UTF-8, máximo 32 KiB, até 64 componentes. Campos de texto de nome/grupo têm limite de 100 caracteres; tipo 32, unidade 24, texto de valor 200. Um dispositivo deve usar tópicos próprios e client ID MQTT único. QoS 1 recomendado; atualizações são idempotentes.

| Tópico | Direção | Retido | Exemplo |
|---|---|---|---|
| `meta` | dispositivo → servidor | sim | `{"name":"Bancada","group":"Grupo A","board":"ESP32","components":[{"id":"led","name":"LED","type":"led","controllable":true}]}` |
| `status` | dispositivo → servidor | sim | `{"status":"online"}`; LWT `{"status":"offline"}` |
| `state` | dispositivo → servidor | sim | `{"values":{"led":true,"temperatura":23.5}}` |
| `heartbeat` | dispositivo → servidor | não | `{"status":"online"}` |
| `command` | servidor → dispositivo | não | `{"requestId":"uuid","component":"led","value":true}` |

Um snapshot `state` deve incluir todos os valores conhecidos para recuperação após reinício; o servidor também aceita atualizações parciais enquanto está ativo. Após comando aceito, o dispositivo aplica o valor e publica snapshot com o mesmo `requestId`: `{"values":{"led":true},"requestId":"uuid"}`. O servidor só confirma quando ID, componente e valor coincidem; caso contrário aguarda até o timeout. O painel não altera o estado otimisticamente. O dispositivo deve validar comando e permitir apenas componentes declarados. Não há garantia transacional: em caso de timeout o comando pode ter sido aplicado mesmo que a confirmação tenha se perdido; consulte o estado posterior antes de repetir. Um cliente MQTT malicioso na rede pode forjar dados ou confirmações; este MVP é para redes confiáveis.

O último heartbeat é medido pelo relógio do servidor e, após reinício, uma presença `online` retida recebe uma nova janela de tolerância até o próximo heartbeat ou expiração. Mensagens malformadas são ignoradas. Metadados e estados retidos não são apagados automaticamente; para remover um dispositivo permanentemente, pare-o e apague os tópicos retidos `meta`, `state` e `status` com publicação de payload vazio e retain no broker (por exemplo `mosquitto_pub -h localhost -t circuitlab/v1/devices/ID/meta -r -n`, repetindo para os demais), depois reinicie o backend. Faça isso apenas para IDs que deseja remover.

## Diagnóstico e limitações

- Painel sem dispositivos: verifique broker, IP e rede, `journalctl -u mosquitto -f`, `journalctl -u circuitlab -f`; teste `mosquitto_sub -h IP_DO_PI -t 'circuitlab/v1/devices/#' -v` com credenciais se necessário.
- MQTT desconectado: confira listener, firewall, usuário/senha e endereço; o painel continua acessível e avisa da falha.
- Placa offline: confira alimentação, Wi-Fi 2,4 GHz, isolamento da rede, IP do broker, Serial Monitor em 115200 e heartbeat. Mantenha `STALE_MS` acima do intervalo de heartbeat e de atrasos da rede.
- LED/botão não respondem: revise GPIO, polaridade, resistor, GND, tipo de LED, boot pins e fiação. O controle remoto só funciona no exemplo habilitado e enquanto online.
- Sem histórico, persistência própria, gerenciamento de usuários, TLS configurado, provisionamento de rede ou segurança contra dispositivos locais maliciosos. Reiniciar o broker sem persistência limpa os retidos até que as placas reconectem. O armazenamento persistente do Mosquitto deve estar ativo; desligamentos abruptos podem perder alterações ainda não gravadas.
- Exemplos de firmware não foram compilados nem testados em placas físicas neste ambiente (Arduino CLI e hardware indisponíveis). Implantação real em Raspberry Pi, Mosquitto e configuração de ponto de acesso também precisam de validação física.
