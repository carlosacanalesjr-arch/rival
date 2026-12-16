import crypto from "node:crypto";

// Server-only. Reads the private program sheet with a Google service account.
//
// Two Vercel environment variables (Settings > Environment Variables), never in the code or repo:
//   GOOGLE_SERVICE_ACCOUNT_KEY   the service account's JSON key file, pasted whole (or base64)
//   GOOGLE_PROGRAMS_SHEET_ID     the sheet's id, or its whole link
// Setup steps: docs/google-sheets-sync.md. Access is read-only (spreadsheets.readonly), and the
// sheet only needs to be shared with the service account's email as a Viewer.

const SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SHEETS_URL = "https://sheets.googleapis.com/v4/spreadsheets";

export class SheetsError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

// The key, or { problem } when it's missing or can't be read. Never returns or logs the key itself.
function readKey() {
  const raw = (process.env.GOOGLE_SERVICE_ACCOUNT_KEY || "").trim();
  if (!raw) return { problem: "missing" };
  try {
    const text = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const key = JSON.parse(text);
    if (!key.client_email || !key.private_key) return { problem: "invalid" };
    return { key: { ...key, private_key: key.private_key.replace(/\\n/g, "\n") } };
  } catch {
    return { problem: "invalid" };
  }
}

// Accepts the id or a link like https://docs.google.com/spreadsheets/d/<id>/edit#gid=0.
export function sheetIdFrom(value) {
  const text = (value || "").trim();
  const fromLink = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(text);
  if (fromLink) return fromLink[1];
  return /^[a-zA-Z0-9-_]{20,}$/.test(text) ? text : null;
}

// What the admin page shows about the setup (no secrets).
export function sheetsSetupStatus() {
  const { key, problem } = readKey();
  const sheetId = sheetIdFrom(process.env.GOOGLE_PROGRAMS_SHEET_ID);
  return {
    keyStatus: problem || "ok",
    serviceAccountEmail: key?.client_email || null,
    sheetIdStatus: !process.env.GOOGLE_PROGRAMS_SHEET_ID ? "missing" : sheetId ? "ok" : "invalid",
    sheetUrl: sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId}/edit` : null,
  };
}

const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

let cachedToken = null; // { token, expiresAt, email }

async function accessToken(key) {
  if (cachedToken && cachedToken.email === key.client_email && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.token;
  }
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })
  );
  let signature;
  try {
    signature = b64url(crypto.createSign("RSA-SHA256").update(`${header}.${claims}`).sign(key.private_key));
  } catch {
    throw new SheetsError("The service account key in GOOGLE_SERVICE_ACCOUNT_KEY can't be read. Paste the whole JSON key file again.", 500);
  }
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claims}.${signature}`,
    }),
    cache: "no-store",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    console.error("Google token request failed", res.status, body.error);
    throw new SheetsError(
      body.error === "invalid_grant"
        ? "Google turned down the service account key. It may have been deleted: make a new key and update GOOGLE_SERVICE_ACCOUNT_KEY."
        : "Couldn't sign in to Google with the service account. Check GOOGLE_SERVICE_ACCOUNT_KEY.",
      502
    );
  }
  cachedToken = { token: body.access_token, expiresAt: Date.now() + (body.expires_in || 3600) * 1000, email: key.client_email };
  return cachedToken.token;
}

async function sheetsGet(url, token, email) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return body;
  const message = body?.error?.message || "";
  console.error("Google Sheets request failed", res.status, message);
  if (res.status === 403 && /has not been used|is disabled|SERVICE_DISABLED/i.test(message + JSON.stringify(body?.error?.details || ""))) {
    throw new SheetsError("The Google Sheets API is turned off in your Google Cloud project. Turn it on (step 1 of the setup guide), wait a minute, and try again.");
  }
  if (res.status === 403) {
    throw new SheetsError(`The sheet isn't shared with the service account. In the sheet, click Share and add ${email} as a Viewer.`);
  }
  if (res.status === 404) {
    throw new SheetsError("Sheet not found. Check GOOGLE_PROGRAMS_SHEET_ID is the right sheet's link or id.");
  }
  throw new SheetsError("Google Sheets didn't answer properly. Try again in a minute.");
}

// Every visible tab: { spreadsheetTitle, tabs: [{ title, rows: string[][] }] }.
export async function readProgramSheet() {
  const { key, problem } = readKey();
  if (problem === "missing") throw new SheetsError("GOOGLE_SERVICE_ACCOUNT_KEY isn't set in Vercel yet (setup guide, step 4).", 503);
  if (problem) throw new SheetsError("GOOGLE_SERVICE_ACCOUNT_KEY isn't a service account JSON key. Paste the whole key file again.", 503);
  const sheetId = sheetIdFrom(process.env.GOOGLE_PROGRAMS_SHEET_ID);
  if (!sheetId) {
    throw new SheetsError(
      process.env.GOOGLE_PROGRAMS_SHEET_ID
        ? "GOOGLE_PROGRAMS_SHEET_ID should be the sheet's link or id."
        : "GOOGLE_PROGRAMS_SHEET_ID isn't set in Vercel yet (setup guide, step 4).",
      503
    );
  }

  const token = await accessToken(key);
  const meta = await sheetsGet(
    `${SHEETS_URL}/${sheetId}?fields=properties.title,sheets.properties(title,hidden)`,
    token,
    key.client_email
  );
  const titles = (meta.sheets || []).map((s) => s.properties).filter((p) => p && !p.hidden).map((p) => p.title);
  if (!titles.length) return { spreadsheetTitle: meta.properties?.title || "", tabs: [] };

  const params = new URLSearchParams({ majorDimension: "ROWS", valueRenderOption: "FORMATTED_VALUE" });
  for (const t of titles) params.append("ranges", `'${t.replace(/'/g, "''")}'`);
  const values = await sheetsGet(`${SHEETS_URL}/${sheetId}/values:batchGet?${params}`, token, key.client_email);
  const ranges = values.valueRanges || [];
  return {
    spreadsheetTitle: meta.properties?.title || "",
    tabs: titles.map((title, i) => ({
      title,
      rows: (ranges[i]?.values || []).map((r) => r.map((c) => (c == null ? "" : String(c)))),
    })),
  };
}
