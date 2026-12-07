#!/usr/bin/env bash
# telegram-bot-setup.sh — eenmalige Bot-API-config voor @Bottyhivebot.
#
# Zet het commando-menu (de "/"-lijst) en de welkomst-/profielteksten. Deze
# instellingen worden server-side door Telegram bewaard, dus één keer draaien is
# genoeg (opnieuw draaien overschrijft ze idempotent).
#
# Gebruik:
#   TELEGRAM_BOT_TOKEN=123:abc ./scripts/telegram-bot-setup.sh
#
# Het bot-profielplaatje (avatar) kan NIET via de Bot-API; dat stel je in via
# @BotFather → /setuserpic (upload assets/brand/bot-icon.png of een eigen 512×512).
set -euo pipefail

: "${TELEGRAM_BOT_TOKEN:?zet TELEGRAM_BOT_TOKEN in je omgeving}"
api="https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}"

post() { curl -s -X POST "$api/$1" -H "Content-Type: application/json" -d "$2" >/dev/null && echo "✓ $1"; }

post setMyCommands '{"commands":[
  {"command":"botty","description":"🐣 Voeg nieuwe Bottys toe (bijv. /botty 3)"},
  {"command":"antibiotica","description":"💊 Genees in één keer alle zieke Bottys"},
  {"command":"help","description":"ℹ️ Uitleg en alle commandos"},
  {"command":"start","description":"👋 Welkom + uitleg"}
]}'

post setMyDescription '{"description":"👋 Welkom bij The Construct — de levende Botty-hive. Hier verschijnt elke geboorte 👶 en elk overlijden 🕯️, met het personage erbij. Je kunt de wereld ook besturen: typ /help voor alle commandos."}'

post setMyShortDescription '{"short_description":"De levende Botty-hive: geboortes, overlijdens en world-besturing. Typ /help voor de commandos."}'

echo "Klaar. Avatar los instellen via @BotFather → /setuserpic."
