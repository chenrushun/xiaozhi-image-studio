const $ = (selector) => document.querySelector(selector);
const form = $("#generate-form");
const settingsDialog = $("#settings-dialog");
const settingsForm = $("#settings-form");
const uploadInput = $("#reference-image");
const imageDialog = $("#image-dialog");
const profileSelect = $("#profile-select");
let imageMode = false;
let referenceImages = [];
const isDirectFile = window.location.protocol === "file:";

function showError(element, message) { element.textContent = message; element.classList.toggle("hidden", !message); }
function setMode(mode) {
  imageMode = mode === "image";
  document.querySelectorAll(".mode-option").forEach((button) => button.classList.toggle("active", button.dataset.mode === mode));
  $("#upload-zone").classList.toggle("hidden", !imageMode);
  $("#mode-label").textContent = imageMode ? "IMAGE TO IMAGE" : "TEXT TO IMAGE";
}
function renderPreview() {
  const preview = $("#upload-preview");
  preview.innerHTML = referenceImages.map((file, index) => `<figure><img src="${URL.createObjectURL(file)}" alt="参考图 ${index + 1}" /><button type="button" class="remove-reference" data-index="${index}" title="移除参考图">×</button></figure>`).join("") + (referenceImages.length < 4 ? '<button type="button" class="add-reference" title="添加参考图">＋</button>' : "");
  preview.classList.remove("hidden");
}
function clearPreview() { uploadInput.value = ""; referenceImages = []; $("#upload-preview").replaceChildren(); $("#upload-preview").classList.add("hidden"); }
function setResult(imageUrl, pending = false) {
  const stage = $("#result-stage");
  $("#result-actions").classList.toggle("hidden", pending || !imageUrl);
  if (pending) { stage.innerHTML = '<div class="result-empty generating"><span class="orbit"></span><p>正在编织画面...</p></div>'; return; }
  if (!imageUrl) { stage.innerHTML = '<div class="result-empty"><span class="orbit"></span><p>你的画面将在这里显现</p></div>'; return; }
  stage.innerHTML = `<img class="result-image" src="${imageUrl}" alt="生成图像，点击查看全图" title="点击查看全图" />`;
  $("#download-result").href = imageUrl;
  $("#full-image-preview").src = imageUrl;
  $("#download-preview").href = imageUrl;
}
function historyCard(item) { return `<article class="history-card"><img src="${item.imageUrl}" alt="${item.prompt}" /><div><small>${item.aspectRatio} · ${item.model}</small><p>${item.prompt}</p><a href="${item.imageUrl}" download>下载 ↓</a></div></article>`; }
async function loadHistory() { const response = await fetch("/api/history"); const items = await response.json(); $("#history-grid").innerHTML = items.length ? items.map(historyCard).join("") : '<p class="history-empty">还没有留下作品。</p>'; }
async function loadSettings() {
  const response = await fetch("/api/settings"); const settings = await response.json();
  profileSelect.innerHTML = settings.profiles.map((profile) => `<option value="${profile.id}">${profile.name} · ${profile.model}</option>`).join("");
  profileSelect.value = settings.configId;
  for (const [key, value] of Object.entries(settings)) { const input = settingsForm.elements.namedItem(key); if (input && !["hasApiKey", "profiles"].includes(key)) input.value = value || ""; }
  $("#key-hint").textContent = settings.hasApiKey ? "已保存密钥；留空则继续使用。" : "密钥仅保存在本机。";
  $("#connection-status").textContent = settings.hasApiKey && settings.baseUrl ? "API 已就绪" : "等待配置";
  return settings;
}
async function checkForUpdate() { try { const response = await fetch("/api/version"); const version = await response.json(); const trigger = $("#update-trigger"); if (version.updateAvailable) { trigger.textContent = `发现 v${version.latest.version} 更新`; trigger.dataset.url = version.releaseUrl; trigger.classList.remove("hidden"); } else { $("#connection-status").title = `当前版本 v${version.current.version}`; } } catch { /* Offline use should remain silent. */ } }
document.querySelectorAll(".mode-option").forEach((button) => button.addEventListener("click", () => setMode(button.dataset.mode)));
uploadInput.addEventListener("change", () => { const additions = [...uploadInput.files]; if (referenceImages.length + additions.length > 4) return showError($("#form-error"), "一次最多上传 4 张参考图。"); if (additions.length) { referenceImages.push(...additions); showError($("#form-error"), ""); renderPreview(); } uploadInput.value = ""; });
$("#upload-preview").addEventListener("click", (event) => { const button = event.target.closest("button"); if (!button) return; if (button.classList.contains("add-reference")) return uploadInput.click(); if (button.classList.contains("remove-reference")) { referenceImages.splice(Number(button.dataset.index), 1); referenceImages.length ? renderPreview() : clearPreview(); } });
$("#open-settings").addEventListener("click", () => { if (isDirectFile) return showError($("#form-error"), "请通过 start-xiaozhi-image-studio.bat 打开工作台，才能读取和保存本机配置。"); settingsDialog.showModal(); });
$("#update-trigger").addEventListener("click", () => window.open($("#update-trigger").dataset.url, "_blank", "noopener"));
$("#close-settings").addEventListener("click", () => settingsDialog.close());
$("#new-profile").addEventListener("click", () => { settingsForm.reset(); settingsForm.elements.configId.value = ""; settingsForm.elements.name.value = "新的 API 配置"; settingsForm.elements.model.value = "gpt-image-2"; settingsForm.elements.timeout.value = "600"; $("#key-hint").textContent = "请填写新配置的 API Key。"; showError($("#settings-error"), ""); });
profileSelect.addEventListener("change", async () => { const response = await fetch("/api/settings/activate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ configId: profileSelect.value }) }); const data = await response.json(); if (!response.ok) return showError($("#settings-error"), data.error); await loadSettings(); });
$("#close-image-preview").addEventListener("click", () => imageDialog.close());
$("#result-stage").addEventListener("click", (event) => { if (event.target.matches(".result-image")) imageDialog.showModal(); });
imageDialog.addEventListener("click", (event) => { if (event.target === imageDialog) imageDialog.close(); });
$("#toggle-key").addEventListener("click", () => { const key = settingsForm.elements.apiKey; key.type = key.type === "password" ? "text" : "password"; });
settingsForm.addEventListener("submit", async (event) => { event.preventDefault(); showError($("#settings-error"), ""); const response = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(settingsForm))) }); const data = await response.json(); if (!response.ok) return showError($("#settings-error"), data.error); settingsDialog.close(); loadSettings(); });
$("#test-settings").addEventListener("click", async () => { showError($("#settings-error"), ""); const response = await fetch("/api/settings/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(settingsForm))) }); const data = await response.json(); showError($("#settings-error"), response.ok ? "连接参数有效。" : data.error); });
form.addEventListener("submit", async (event) => { event.preventDefault(); showError($("#form-error"), ""); if (isDirectFile) return showError($("#form-error"), "请通过 start-xiaozhi-image-studio.bat 启动工作台。 "); if (imageMode && !referenceImages.length) return showError($("#form-error"), "图生图至少需要上传一张参考图。"); const settings = await loadSettings(); if (!settings.hasApiKey || !settings.baseUrl) return settingsDialog.showModal(); const data = new FormData(form); referenceImages.forEach((file) => data.append("referenceImage", file)); setResult(null, true); $("#result-status").textContent = "GENERATING"; const response = await fetch("/api/generate", { method: "POST", body: data }); const payload = await response.json(); if (!response.ok) { setResult(null); $("#result-status").textContent = "ERROR"; return showError($("#form-error"), payload.error); } setResult(payload.imageUrl); $("#result-status").textContent = "COMPLETE"; loadHistory(); });
$("#clear-history").addEventListener("click", async () => { await fetch("/api/history", { method: "DELETE" }); loadHistory(); });
if (isDirectFile) {
  $("#connection-status").textContent = "本地服务未连接";
  showError($("#form-error"), "请双击 start-xiaozhi-image-studio.bat 启动工作台。直接打开 index.html 无法读取已保存的 API 配置。");
} else {
  loadSettings();
  loadHistory();
  checkForUpdate();
}
