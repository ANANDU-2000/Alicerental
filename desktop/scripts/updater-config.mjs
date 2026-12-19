// Writes the extra Tauri config used when the updater signing key is set up in CI.
// The public key comes from the repository variable TAURI_UPDATER_PUBKEY; the private key never
// leaves GitHub's secret store (TAURI_SIGNING_PRIVATE_KEY).
import { writeFileSync } from "node:fs";
const pubkey = process.env.TAURI_UPDATER_PUBKEY;
if (!pubkey) throw new Error("TAURI_UPDATER_PUBKEY is not set");
writeFileSync(new URL("../src-tauri/tauri.updater.conf.json", import.meta.url), JSON.stringify({
  bundle: { createUpdaterArtifacts: true },
  plugins: {
    updater: {
      pubkey,
      endpoints: ["https://github.com/ANANDU-2000/Alicerental/releases/latest/download/latest.json"],
      windows: { installMode: "passive" },
    },
  },
}, null, 2));
console.log("updater config written");
