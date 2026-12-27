# AlbionHub Auto Screen Watcher (Windows Built-in OCR)

Passively reads your **Gold & Silver balance** and **in-game Buy/Sell spread** whenever the **"Get Gold!"** window is open in Albion Online — zero external installs, zero memory reading, 100% ToS-safe.

## Quick Start
1. Open **AlbionHub** in your browser → click **Wallet & Watcher** → copy the PowerShell command (or save your `url`, `apiKey`, and `server` into `watcher\config.json` and double-click `start-watcher.bat`).
2. Keep `albiondata-client` running as well so hourly AODP chart data stays fresh.
3. Whenever you open **"Get Gold!"** in Albion Online, your Wallet balance & server Spread % auto-sync to AlbionHub within 3 seconds!

## Example `watcher\config.json`
```json
{
  "url": "http://localhost:8080/api/agent/ingest",
  "apiKey": "ah_your_api_key_here",
  "server": "east"
}
```
