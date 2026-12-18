#!/usr/bin/env node
// Owner password reset helper. It touches no database: it prints one SQL statement that you paste
// into Neon's SQL Editor (production branch). Only the password for that username changes; every
// room, booking, payment and setting stays as it is.
//
//   node hash-password.mjs <username>
//
// It asks for the new password twice with the typing hidden. The password never leaves this
// computer; only its scrypt hash is printed, in the same format the app uses (src/lib/auth.ts).
import { randomBytes, scrypt } from "node:crypto";
import readline from "node:readline";

const N = 16384, R = 8, P = 1, LEN = 64;

const username = (process.argv[2] || "").trim().toLowerCase();
if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
  console.error("Usage: node hash-password.mjs <username>\nFind the username in Neon with: select username, name, role, active from users;");
  process.exit(1);
}

// One reader for both questions, with what is typed hidden.
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
rl._writeToOutput = () => {};
const lines = rl[Symbol.asyncIterator]();
async function ask(prompt) {
  process.stdout.write(prompt);
  const { value } = await lines.next();
  process.stdout.write("\n");
  return value ?? "";
}

const pw = await ask("New password (hidden): ");
const again = await ask("Type it again (hidden): ");
rl.close();
if (pw.length < 8 || pw.length > 128) { console.error("Use 8 to 128 characters. Nothing was printed."); process.exit(1); }
if (again !== pw) { console.error("The two passwords don't match. Nothing was printed."); process.exit(1); }

const salt = randomBytes(16);
const key = await new Promise((res, rej) => scrypt(pw, salt, LEN, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));
const hash = ["scrypt", N, R, P, salt.toString("base64"), key.toString("base64")].join("$");

console.log(`
Paste this into Neon's SQL Editor (production branch) and run it.
It should say UPDATE 1. If it says UPDATE 0, the username is wrong and nothing changed.

update users set password_hash = '${hash}', active = true, version = version + 1, updated_at = now()
  where username = '${username}' and role = 'owner';
`);
