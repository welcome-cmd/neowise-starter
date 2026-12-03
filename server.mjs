import { createServer } from "node:http";
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { classify } from "./mock-ai.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));
const MODEL_TIMEOUT_MS = 300;
const TOPICS = new Set(["delivery", "pricing", "other"]);

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

function invalidInput() {
  return { statusCode: 400, body: { status: "invalid_input" } };
}

function manualReview() {
  return {
    statusCode: 200,
    body: { status: "manual_review", topic: null, draft: null },
  };
}

function readRequestText(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data?.text !== "string") return null;
  const text = data.text.trim();
  return text || null;
}

function readModelReply(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const draft = typeof data?.draft === "string" ? data.draft.trim() : "";
  if (!TOPICS.has(data?.topic) || !draft) return null;
  return { status: "ready", topic: data.topic, draft };
}

async function askModel(text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
  try {
    return await classify(text, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function triage(rawBody) {
  const text = readRequestText(rawBody);
  if (!text) return invalidInput();
  try {
    const reply = readModelReply(await askModel(text));
    return reply ? { statusCode: 200, body: reply } : manualReview();
  } catch {
    return manualReview();
  }
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

export function createApp() {
  return createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(html);
      return;
    }
    if (request.method !== "POST" || request.url !== "/api/triage") {
      return json(response, 404, { status: "not_found" });
    }
    try {
      const outcome = await triage(await readBody(request));
      json(response, outcome.statusCode, outcome.body);
    } catch {
      json(response, 500, { status: "server_error" });
    }
  });
}

function isExecutedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  createApp().listen(Number(process.env.PORT || 3000), "127.0.0.1");
}
