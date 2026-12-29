/* CircuitLab: configure as constantes abaixo antes de gravar.
 * Bibliotecas: PubSubClient e ArduinoJson 6.x. Não exponha o broker à internet. */
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

const char* WIFI_SSID = "SUA_REDE";
const char* WIFI_PASSWORD = "SUA_SENHA";
const char* MQTT_HOST = "192.168.1.100";
const uint16_t MQTT_PORT = 1883;
const char* MQTT_USER = ""; // opcional
const char* MQTT_PASSWORD = "";
// Vazio usa o MAC da interface Wi-Fi, persistente para esta placa. Use ID único.
const char* DEVICE_ID = "";
const char* DEVICE_NAME = "Experimento multiplo";
const char* GROUP_NAME = "Grupo Gama";
const char* BOARD_TYPE = "ESP32";
const int LED_PIN = 2;       // confira a pinagem real de sua placa
const int BUTTON_PIN = 18; // botão entre pino e GND; INPUT_PULLUP
const int SECOND_LED_PIN = 19;
const int ANALOG_PIN = 34; // ADC1 recomendado quando Wi-Fi está ativo
const bool REMOTE_LED = false; // somente o LED principal pode ser controlado
const bool MULTI = true;
const unsigned long HEARTBEAT_MS = 15000;
const unsigned long TELEMETRY_MS = 10000;
const unsigned long DEBOUNCE_MS = 35;
WiFiClient wifi;
PubSubClient mqtt(wifi);
String id, base;
bool led = false, button = false, secondLed = false, lastReading = false;
int analogValue = 0;
unsigned long lastDebounce = 0, lastWifi = 0, lastMqtt = 0, lastHeartbeat = 0, lastTelemetry = 0;
void publishJson(const char* suffix, JsonDocument& doc, bool retain) {
  char buffer[2048]; size_t n = serializeJson(doc, buffer, sizeof(buffer));
  if (n && n < sizeof(buffer)) mqtt.publish((base + suffix).c_str(), (const uint8_t*)buffer, n, retain);
}
void status(const char* s) { StaticJsonDocument<64> doc; doc["status"] = s; publishJson("/status", doc, true); }
void snapshot(const char* requestId = nullptr) {
  StaticJsonDocument<512> doc; JsonObject v = doc.createNestedObject("values");
  v["led"] = led; v["button"] = button;
  if (MULTI) { v["led2"] = secondLed; v["analog"] = analogValue; }
  if (requestId) doc["requestId"] = requestId;
  publishJson("/state", doc, true);
}
void metadata() {
  StaticJsonDocument<1024> doc; doc["name"] = DEVICE_NAME; doc["group"] = GROUP_NAME; doc["board"] = BOARD_TYPE;
  JsonArray a = doc.createNestedArray("components");
  JsonObject c = a.createNestedObject(); c["id"] = "led"; c["name"] = "LED principal"; c["type"] = "led"; c["controllable"] = REMOTE_LED;
  c = a.createNestedObject(); c["id"] = "button"; c["name"] = "Botão"; c["type"] = "button";
  if (MULTI) { c = a.createNestedObject(); c["id"] = "led2"; c["name"] = "LED secundário"; c["type"] = "led"; c = a.createNestedObject(); c["id"] = "analog"; c["name"] = "Entrada analógica"; c["type"] = "analog"; c["unit"] = "ADC"; }
  publishJson("/meta", doc, true);
}
void callback(char* topic, byte* payload, unsigned int length) {
  if (!REMOTE_LED || String(topic) != base + "/command" || length > 512) return;
  StaticJsonDocument<512> doc; if (deserializeJson(doc, payload, length)) return;
  if (String(doc["component"] | "") != "led" || !doc["value"].is<bool>() || !doc["requestId"].is<const char*>()) return;
  const char* requestId = doc["requestId"]; if (strlen(requestId) > 100) return;
  led = doc["value"].as<bool>(); digitalWrite(LED_PIN, led ? HIGH : LOW); snapshot(requestId);
}
void connectMqtt() {
  String clientId = "cl-" + id; String willTopic = base + "/status";
  bool ok = mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASSWORD, willTopic.c_str(), 1, true, "{\"status\":\"offline\"}");
  if (ok) { mqtt.subscribe((base + "/command").c_str(), 1); metadata(); status("online"); snapshot(); Serial.println("MQTT conectado"); }
}
void setup() {
  Serial.begin(115200); pinMode(LED_PIN, OUTPUT); pinMode(BUTTON_PIN, INPUT_PULLUP);
  if (MULTI) { pinMode(SECOND_LED_PIN, OUTPUT); pinMode(ANALOG_PIN, INPUT); }
  WiFi.mode(WIFI_STA); WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  id = DEVICE_ID; if (!id.length()) { id = WiFi.macAddress(); id.replace(":", ""); id = "esp-" + id; }
  base = "circuitlab/v1/devices/" + id; Serial.println("ID: " + id);
  mqtt.setServer(MQTT_HOST, MQTT_PORT); mqtt.setCallback(callback); mqtt.setBufferSize(2048);
}
void loop() {
  unsigned long now = millis();
  if (WiFi.status() != WL_CONNECTED && now - lastWifi >= 5000) { lastWifi = now; WiFi.reconnect(); }
  if (WiFi.status() == WL_CONNECTED && !mqtt.connected() && now - lastMqtt >= 3000) { lastMqtt = now; connectMqtt(); }
  if (mqtt.connected()) mqtt.loop();
  bool reading = digitalRead(BUTTON_PIN) == LOW;
  if (reading != lastReading) { lastDebounce = now; lastReading = reading; }
  if (now - lastDebounce >= DEBOUNCE_MS && reading != button) {
    button = reading; if (button) { led = !led; digitalWrite(LED_PIN, led ? HIGH : LOW); if (MULTI) { secondLed = !secondLed; digitalWrite(SECOND_LED_PIN, secondLed ? HIGH : LOW); } }
    if (mqtt.connected()) snapshot();
  }
  if (mqtt.connected() && now - lastHeartbeat >= HEARTBEAT_MS) { lastHeartbeat = now; StaticJsonDocument<64> doc; doc["status"] = "online"; publishJson("/heartbeat", doc, false); }
  if (MULTI && now - lastTelemetry >= TELEMETRY_MS) { lastTelemetry = now; int next = analogRead(ANALOG_PIN); if (abs(next - analogValue) >= 20) { analogValue = next; if (mqtt.connected()) snapshot(); } }
}
