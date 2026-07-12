const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");

const ROOT = __dirname;
const DATA_DIR = path.join(os.homedir(), "xiaozhi image studio");
const INPUT_DIR = path.join(ROOT, "input");
const OUTPUT_DIR = path.join(ROOT, "output");
const ENV_FILE = path.join(ROOT, ".env");
const CONFIGS_FILE = path.join(ROOT, "api-configs.json");
const VERSION_FILE = path.join(ROOT, "version.json");
const REMOTE_VERSION_URL = "https://raw.githubusercontent.com/chenrushun/xiaozhi-image-studio/main/version.json";
const RELEASES_URL = "https://github.com/chenrushun/xiaozhi-image-studio/releases";
const LEGACY_SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const HISTORY_FILE = path.join(OUTPUT_DIR, "history.json");
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const IMAGE_TYPES = new Map([["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"]]);
const MIME_BY_EXTENSION = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

async function ensureData() { await Promise.all([fs.mkdir(DATA_DIR, { recursive: true }), fs.mkdir(INPUT_DIR, { recursive: true }), fs.mkdir(OUTPUT_DIR, { recursive: true })]); }
async function readJson(file, fallback) { try { return JSON.parse(await fs.readFile(file, "utf8")); } catch { return fallback; } }
async function writeJson(file, value) { await ensureData(); await fs.writeFile(file, JSON.stringify(value, null, 2), "utf8"); }
function safeSettings(input = {}) { return { name: String(input.name || "我的图像服务"), provider: "openai-compatible", baseUrl: String(input.baseUrl || "").replace(/\/$/, ""), apiKey: String(input.apiKey || ""), apiMode: "images", model: String(input.model || "gpt-image-2"), timeout: Math.min(1200, Math.max(30, Number(input.timeout) || 600)) }; }
function parseEnv(source) { const values = {}; for (const line of source.split(/\r?\n/)) { const match = /^([A-Z_]+)=(.*)$/.exec(line); if (match) values[match[1]] = match[2]; } return values; }
async function writeEnvSettings(settings) { const lines = ["# Xiaozhi Image Studio local configuration", `IMAGE_NAME=${settings.name}`, `IMAGE_BASE_URL=${settings.baseUrl}`, `IMAGE_API_KEY=${settings.apiKey}`, `IMAGE_MODEL=${settings.model}`, `IMAGE_TIMEOUT=${settings.timeout}`]; await fs.writeFile(ENV_FILE, `${lines.join("\n")}\n`, "utf8"); }
async function initialSettings() { try { const env = parseEnv(await fs.readFile(ENV_FILE, "utf8")); return safeSettings({ name: env.IMAGE_NAME, baseUrl: env.IMAGE_BASE_URL, apiKey: env.IMAGE_API_KEY, model: env.IMAGE_MODEL, timeout: env.IMAGE_TIMEOUT }); } catch { return safeSettings(await readJson(LEGACY_SETTINGS_FILE, {})); } }
async function getConfigStore() { const stored = await readJson(CONFIGS_FILE, null); if (stored?.profiles?.length) return stored; const settings = await initialSettings(); const profile = { id: crypto.randomUUID(), ...settings }; const store = { activeId: profile.id, profiles: [profile] }; await writeJson(CONFIGS_FILE, store); await writeEnvSettings(profile); return store; }
async function getSettings() { const store = await getConfigStore(); return store.profiles.find((profile) => profile.id === store.activeId) || store.profiles[0]; }
async function settingsPayload() { const store = await getConfigStore(); const settings = await getSettings(); return { ...publicSettings(settings), configId: settings.id, profiles: store.profiles.map((profile) => ({ id: profile.id, name: profile.name, baseUrl: profile.baseUrl, model: profile.model, hasApiKey: Boolean(profile.apiKey) })) }; }
function publicSettings(settings) { const { apiKey, ...rest } = settings; return { ...rest, hasApiKey: Boolean(apiKey) }; }
function compareVersions(left, right) { const a = String(left).replace(/^v/, "").split(".").map(Number); const b = String(right).replace(/^v/, "").split(".").map(Number); for (let index = 0; index < Math.max(a.length, b.length); index += 1) { if ((a[index] || 0) !== (b[index] || 0)) return (a[index] || 0) - (b[index] || 0); } return 0; }
async function versionInfo() { const current = await readJson(VERSION_FILE, { version: "0.0.0" }); const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 5000); try { const response = await fetch(REMOTE_VERSION_URL, { signal: controller.signal }); if (!response.ok) throw new Error("remote version unavailable"); const latest = await response.json(); return { current, latest, updateAvailable: compareVersions(latest.version, current.version) > 0, releaseUrl: RELEASES_URL }; } catch { return { current, latest: null, updateAvailable: false, releaseUrl: RELEASES_URL }; } finally { clearTimeout(timer); } }
function reply(res, status, body) { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(body)); }
function getBody(req, limit = MAX_UPLOAD_BYTES + 1024 * 1024) { return new Promise((resolve, reject) => { const chunks = []; let size = 0; req.on("data", chunk => { size += chunk.length; if (size > limit) { reject(new Error("上传文件不能超过 20 MB。")); req.destroy(); } else chunks.push(chunk); }); req.on("end", () => resolve(Buffer.concat(chunks))); req.on("error", reject); }); }
function parseMultipart(buffer, contentType) {
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType); if (!boundaryMatch) throw new Error("无效的上传请求。");
  const boundary = Buffer.from(`--${boundaryMatch[1] || boundaryMatch[2]}`); const fields = {}; const images = [];
  let cursor = buffer.indexOf(boundary) + boundary.length + 2;
  while (cursor > boundary.length) { const next = buffer.indexOf(boundary, cursor); if (next < 0) break; const part = buffer.subarray(cursor, next - 2); const headerEnd = part.indexOf("\r\n\r\n"); if (headerEnd > -1) { const headers = part.subarray(0, headerEnd).toString(); const content = part.subarray(headerEnd + 4); const name = /name="([^"]+)"/.exec(headers)?.[1]; const filename = /filename="([^"]*)"/.exec(headers)?.[1]; const type = /Content-Type:\s*([^\r\n]+)/i.exec(headers)?.[1]?.toLowerCase(); if (name && filename) images.push({ filename, type, buffer: content }); else if (name) fields[name] = content.toString("utf8"); } cursor = next + boundary.length + 2; }
  return { fields, images };
}
function validateImages(images) { if (images.length > 4) throw new Error("一次最多上传 4 张参考图。"); const signatures = { "image/png": "89504e47", "image/jpeg": "ffd8ff", "image/webp": "52494646" }; for (const image of images) { if (!IMAGE_TYPES.has(image.type) || image.buffer.length > MAX_UPLOAD_BYTES || !image.buffer.subarray(0, 4).toString("hex").startsWith(signatures[image.type])) throw new Error("参考图必须是 20 MB 以内的 PNG、JPEG 或 WebP。"); } }
function imageSize(ratio) { return ({ "1:1": "1024x1024", "3:4": "1024x1536", "4:3": "1536x1024", "16:9": "1536x1024", "9:16": "1024x1536" })[ratio] || "1024x1024"; }
async function callProvider(settings, prompt, ratio, images) {
  const url = `${settings.baseUrl}${images.length ? "/images/edits" : "/images/generations"}`;
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), settings.timeout * 1000);
  try {
    let body; const headers = { Authorization: `Bearer ${settings.apiKey}` };
    if (images.length) { body = new FormData(); body.append("model", settings.model); body.append("prompt", prompt); body.append("size", imageSize(ratio)); images.forEach((image) => body.append("image", new Blob([image.buffer], { type: image.type }), image.filename)); }
    else { headers["Content-Type"] = "application/json"; body = JSON.stringify({ model: settings.model, prompt, size: imageSize(ratio) }); }
    const response = await fetch(url, { method: "POST", headers, body, signal: controller.signal }); const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error?.message || data?.message || `图像服务返回 ${response.status}`);
    const item = Array.isArray(data?.data) ? data.data[0] : Array.isArray(data?.images) ? data.images[0] : data?.data || data?.image || data?.output?.[0] || data?.output;
    if (typeof item === "string") return item.startsWith("http") ? { url: item } : { b64_json: item };
    if (!item?.url && !item?.b64_json && !item?.b64) throw new Error("图像服务没有返回可用的图片 URL 或 Base64 数据。"); return { url: item.url, b64_json: item.b64_json || item.b64 };
  } catch (error) { if (error.name === "AbortError") throw new Error("图像服务请求超时。"); throw error; } finally { clearTimeout(timer); }
}
async function saveImage(item) { const id = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`; let bytes; let extension = "png"; if (item.b64_json) bytes = Buffer.from(item.b64_json, "base64"); else { const response = await fetch(item.url); if (!response.ok) throw new Error("图像服务已返回结果，但无法下载图片文件。"); const type = response.headers.get("content-type")?.split(";")[0]; extension = IMAGE_TYPES.get(type) || "png"; bytes = Buffer.from(await response.arrayBuffer()); } const filename = `${id}.${extension}`; await fs.writeFile(path.join(OUTPUT_DIR, filename), bytes); return `/output/${filename}`; }
async function saveInputs(images) { const saved = []; for (const image of images) { const filename = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${IMAGE_TYPES.get(image.type)}`; await fs.writeFile(path.join(INPUT_DIR, filename), image.buffer); saved.push(`/input/${filename}`); } return saved; }
async function saveHistory(entry) { const history = await readJson(HISTORY_FILE, []); const kept = [entry, ...history].slice(0, 30); await Promise.all(history.slice(29).map(item => item.imageUrl ? fs.unlink(path.join(ROOT, item.imageUrl.replace(/^\//, ""))).catch(() => {}) : null)); await writeJson(HISTORY_FILE, kept); }
async function serveStatic(res, file) { const target = path.resolve(ROOT, file === "/" ? "index.html" : `.${file}`); if (!target.startsWith(ROOT)) return reply(res, 403, { error: "禁止访问。" }); try { const content = await fs.readFile(target); res.writeHead(200, { "Content-Type": MIME_BY_EXTENSION[path.extname(target)] || "application/octet-stream" }); res.end(content); } catch { reply(res, 404, { error: "未找到文件。" }); } }

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/output/") || url.pathname.startsWith("/input/")) { const file = path.resolve(ROOT, `.${url.pathname}`); const allowed = url.pathname.startsWith("/output/") ? OUTPUT_DIR : INPUT_DIR; if (!file.startsWith(allowed)) return reply(res, 403, { error: "禁止访问。" }); const content = await fs.readFile(file); res.writeHead(200, { "Content-Type": MIME_BY_EXTENSION[path.extname(file)] || "application/octet-stream" }); return res.end(content); }
    if (req.method === "GET" && url.pathname === "/api/settings") return reply(res, 200, await settingsPayload());
    if (req.method === "GET" && url.pathname === "/api/version") return reply(res, 200, await versionInfo());
    if (req.method === "PUT" && url.pathname === "/api/settings") { const store = await getConfigStore(); const input = JSON.parse((await getBody(req)).toString()); const current = store.profiles.find((profile) => profile.id === input.configId) || {}; const settings = safeSettings({ ...current, ...input, apiKey: input.apiKey || current.apiKey }); if (!/^https?:\/\//.test(settings.baseUrl)) return reply(res, 400, { error: "请输入有效的 Base URL。" }); const profile = { id: current.id || crypto.randomUUID(), ...settings }; const index = store.profiles.findIndex((item) => item.id === profile.id); if (index > -1) store.profiles[index] = profile; else store.profiles.push(profile); store.activeId = profile.id; await writeJson(CONFIGS_FILE, store); await writeEnvSettings(profile); return reply(res, 200, await settingsPayload()); }
    if (req.method === "POST" && url.pathname === "/api/settings/activate") { const { configId } = JSON.parse((await getBody(req)).toString()); const store = await getConfigStore(); const profile = store.profiles.find((item) => item.id === configId); if (!profile) return reply(res, 404, { error: "未找到该 API 配置。" }); store.activeId = profile.id; await writeJson(CONFIGS_FILE, store); await writeEnvSettings(profile); return reply(res, 200, await settingsPayload()); }
    if (req.method === "POST" && url.pathname === "/api/settings/test") { const input = safeSettings(JSON.parse((await getBody(req)).toString())); if (!input.baseUrl || !input.apiKey) return reply(res, 400, { error: "请填写 Base URL 和 API Key。" }); const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), Math.min(input.timeout, 30) * 1000); try { const response = await fetch(`${input.baseUrl}/models`, { headers: { Authorization: `Bearer ${input.apiKey}` }, signal: controller.signal }); if (!response.ok) return reply(res, 400, { error: `连接失败：服务返回 ${response.status}。请检查 Base URL 和 API Key。` }); return reply(res, 200, { ok: true }); } catch (error) { return reply(res, 400, { error: error.name === "AbortError" ? "连接超时。" : "无法连接到该 Base URL。" }); } finally { clearTimeout(timer); } }
    if (req.method === "GET" && url.pathname === "/api/history") return reply(res, 200, await readJson(HISTORY_FILE, []));
    if (req.method === "DELETE" && url.pathname === "/api/history") { const history = await readJson(HISTORY_FILE, []); await Promise.all(history.map(item => fs.unlink(path.join(ROOT, item.imageUrl.replace(/^\//, ""))).catch(() => {}))); await writeJson(HISTORY_FILE, []); return reply(res, 200, { ok: true }); }
    if (req.method === "POST" && url.pathname === "/api/generate") { const { fields, images } = parseMultipart(await getBody(req, MAX_UPLOAD_BYTES * 4 + 1024 * 1024), req.headers["content-type"] || ""); const prompt = String(fields.prompt || "").trim(); if (!prompt) return reply(res, 400, { error: "请输入画面描述。" }); validateImages(images); const settings = await getSettings(); if (!settings.baseUrl || !settings.apiKey) return reply(res, 400, { error: "请先完成 API 配置。" }); const inputUrls = await saveInputs(images); const item = await callProvider(settings, prompt, fields.aspectRatio, images); const imageUrl = await saveImage(item); const entry = { id: crypto.randomUUID(), imageUrl, inputUrls, prompt, aspectRatio: fields.aspectRatio, model: settings.model, createdAt: new Date().toISOString(), usedReference: Boolean(images.length) }; await saveHistory(entry); return reply(res, 200, entry); }
    return serveStatic(res, url.pathname);
  } catch (error) { console.error(error); reply(res, 500, { error: error.message || "服务发生未知错误。" }); }
}).listen(4173, "127.0.0.1", async () => { await ensureData(); console.log("Xiaozhi Image Studio running at http://127.0.0.1:4173"); });
