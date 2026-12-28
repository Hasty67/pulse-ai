
/* =========================================
   PULSE AI — FRONTEND
   Version 0.4.0
========================================= */

const API = "/api";
const STORAGE_KEY = "pulse_ai_v1";
const ADMIN_KEY_STORAGE = "pulse_admin_key";

const defaultState = {
  videos: [],
  schedules: [],
  published: [],
  workspace: "My Creator Workspace"
};

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return { ...defaultState, ...(saved || {}) };
  } catch {
    return { ...defaultState };
  }
}

let state = loadState();
let selectedFile = null;
let previewUrl = null;
let uploading = false;
let toastTimer;

const $ = id => document.getElementById(id);

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function toast(message) {
  const element = $("toast");
  element.textContent = message;
  element.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove("show"), 3200);
}

function openModal(id) {
  $(id).classList.remove("hidden");
}

function closeModal(id) {
  $(id).classList.add("hidden");
}

function addActivity(message) {
  state.activity = state.activity || [];
  state.activity.unshift({
    message,
    date: new Date().toISOString()
  });
  state.activity = state.activity.slice(0, 12);
  saveState();
}

function goToPage(page) {
  document.querySelectorAll(".page").forEach(el => {
    el.classList.toggle("active", el.id === `page-${page}`);
  });

  document.querySelectorAll(".nav-link").forEach(el => {
    el.classList.toggle("active", el.dataset.page === page);
  });

  const titles = {
    overview: "Overview",
    library: "Video Library",
    schedule: "Schedule",
    channels: "Connected Channels",
    analytics: "Analytics",
    settings: "Settings"
  };

  $("pageTitle").textContent = titles[page] || "Overview";
  $("sidebar").classList.remove("mobile-open");
}

document.querySelectorAll(".nav-link").forEach(button => {
  button.addEventListener("click", () => goToPage(button.dataset.page));
});

document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => goToPage(button.dataset.go));
});

$("mobileMenu").addEventListener("click", () => {
  $("sidebar").classList.toggle("mobile-open");
});

document.querySelectorAll("[data-close]").forEach(button => {
  button.addEventListener("click", () => closeModal(button.dataset.close));
});

document.querySelectorAll(".modal-backdrop").forEach(backdrop => {
  backdrop.addEventListener("click", event => {
    if (event.target === backdrop) closeModal(backdrop.id);
  });
});

function openUpload() {
  resetUploadForm();
  openModal("uploadModal");
}

["topUpload", "quickUpload", "libraryUpload"].forEach(id => {
  $(id).addEventListener("click", openUpload);
});

$("videoFile").addEventListener("change", event => {
  selectedFile = event.target.files?.[0] || null;

  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;

  if (!selectedFile) {
    $("selectedFileName").textContent = "No video selected";
    $("videoPreview").classList.add("hidden");
    return;
  }

  $("selectedFileName").textContent =
    `${selectedFile.name} · ${formatBytes(selectedFile.size)}`;

  if (selectedFile.type.startsWith("video/")) {
    previewUrl = URL.createObjectURL(selectedFile);
    $("videoPreview").src = previewUrl;
    $("videoPreview").classList.remove("hidden");

    if (!$("videoTitle").value) {
      $("videoTitle").value = selectedFile.name.replace(/\.[^.]+$/, "");
    }
  }
});

function resetUploadForm() {
  $("uploadForm").reset();
  selectedFile = null;

  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;

  $("videoPreview").removeAttribute("src");
  $("videoPreview").classList.add("hidden");
  $("selectedFileName").textContent = "No video selected";
  $("uploadProgress").classList.add("hidden");
  $("uploadResult").classList.add("hidden");
  $("publishButton").disabled = false;
  $("publishButton").textContent = "Publish to YouTube";
  uploading = false;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  return `${(bytes / (1024 ** index)).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function getAdminKey() {
  let key = sessionStorage.getItem(ADMIN_KEY_STORAGE);

  if (!key) {
    key = prompt("Enter your PULSE AI publishing key:");

    if (!key) return null;

    sessionStorage.setItem(ADMIN_KEY_STORAGE, key.trim());
    key = key.trim();
  }

  return key;
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    cache: "no-store",
    ...options,
    headers: {
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }

  return data;
}

async function checkYouTubeConnection() {
  try {
    const data = await apiRequest("/youtube/status");

    const connected = Boolean(data.connected);

    $("connectedChannels").textContent = connected ? "1" : "0";
    $("channelStatNote").textContent = connected
      ? "YouTube connected"
      : "No channels connected";

    $("youtubeSummary").textContent = connected
      ? data.channelTitle
      : "Not connected";

    $("youtubeChannelName").textContent = connected
      ? data.channelTitle
      : "No YouTube channel connected";

    $("youtubeChannelStatus").textContent = connected
      ? "Connected and ready for upload"
      : "Not connected";

    $("youtubeIndicator").classList.toggle("connected", connected);

    $("connectYouTube").textContent = connected
      ? "Reconnect YouTube"
      : "Connect YouTube";

    $("disconnectYouTube").classList.toggle("hidden", !connected);

    return connected;
  } catch (error) {
    $("channelStatNote").textContent = "Status unavailable";
    $("youtubeSummary").textContent = "Could not verify connection";
    $("youtubeChannelName").textContent = "Connection check failed";
    $("youtubeChannelStatus").textContent = error.message;
    return false;
  }
}

$("connectYouTube").addEventListener("click", () => {
  window.location.href = `${API}/auth/youtube`;
});

$("disconnectYouTube").addEventListener("click", async () => {
  const key = getAdminKey();
  if (!key) return;

  if (!confirm("Disconnect the YouTube channel from PULSE AI?")) return;

  try {
    await apiRequest("/youtube/disconnect", {
      method: "POST",
      headers: { "X-Pulse-Admin-Key": key }
    });

    sessionStorage.removeItem(ADMIN_KEY_STORAGE);
    await checkYouTubeConnection();
    toast("YouTube disconnected.");
  } catch (error) {
    toast(error.message);
  }
});

function setProgress(percent, label) {
  $("uploadProgress").classList.remove("hidden");
  $("progressBar").style.width = `${percent}%`;
  $("progressPercent").textContent = `${Math.round(percent)}%`;
  $("progressLabel").textContent = label;
}

function showUploadResult(message, isError = false) {
  const result = $("uploadResult");
  result.classList.remove("hidden", "error");
  if (isError) result.classList.add("error");
  result.textContent = message;
}

function transferVideo(uploadUrl, file) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");

    xhr.upload.onprogress = event => {
      if (event.lengthComputable) {
        const percent = (event.loaded / event.total) * 100;
        setProgress(percent, "Uploading video to YouTube…");
      }
    };

    xhr.onload = () => {
      let data = {};

      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {}

      if (xhr.status >= 200 && xhr.status < 300 && data.id) {
        resolve(data);
      } else {
        reject(new Error(
          data.error?.message ||
          `YouTube upload failed (${xhr.status}).`
        ));
      }
    };

    xhr.onerror = () => reject(new Error(
      "The browser could not reach YouTube's upload service. Check the connection or browser CORS restrictions."
    ));

    xhr.onabort = () => reject(new Error("Upload cancelled."));

    xhr.send(file);
  });
}

$("uploadForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (uploading) return;

  if (!selectedFile) {
    toast("Choose a video first.");
    return;
  }

  if (!selectedFile.type.startsWith("video/")) {
    toast("Select a valid video file.");
    return;
  }

  const title = $("videoTitle").value.trim();

  if (!title || title.length > 100) {
    toast("Enter a title of 100 characters or fewer.");
    return;
  }

  const connected = await checkYouTubeConnection();

  if (!connected) {
    toast("Connect your YouTube channel first.");
    return;
  }

  const adminKey = getAdminKey();
  if (!adminKey) return;

  uploading = true;
  $("publishButton").disabled = true;
  $("publishButton").textContent = "Publishing…";
  $("uploadResult").classList.add("hidden");
  setProgress(0, "Preparing YouTube upload…");

  try {
    const session = await apiRequest("/youtube/upload-session", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Pulse-Admin-Key": adminKey
      },
      body: JSON.stringify({
        title,
        description: $("videoDescription").value,
        mimeType: selectedFile.type,
        fileSize: selectedFile.size,
        privacyStatus: $("videoPrivacy").value
      })
    });

    setProgress(0, "Uploading video to YouTube…");

    const uploaded = await transferVideo(session.uploadUrl, selectedFile);
    const videoUrl = `https://www.youtube.com/watch?v=${uploaded.id}`;

    const record = {
      id: crypto.randomUUID(),
      title,
      description: $("videoDescription").value,
      filename: selectedFile.name,
      size: selectedFile.size,
      platform: "YouTube",
      youtubeId: uploaded.id,
      url: videoUrl,
      publishedAt: new Date().toISOString()
    };

    state.videos.unshift(record);
    state.published.unshift(record);
    saveState();
    addActivity(`Published "${title}" to YouTube`);

    setProgress(100, "Upload complete!");
    showUploadResult(`Published successfully! YouTube video ID: ${uploaded.id}`);
    toast("Your video was uploaded to YouTube.");

    renderAll();

    const link = document.createElement("a");
    link.href = videoUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open video on YouTube";
    link.className = "result-link";
    $("uploadResult").appendChild(document.createElement("br"));
    $("uploadResult").appendChild(link);
  } catch (error) {
    showUploadResult(error.message, true);
    toast(error.message);
  } finally {
    uploading = false;
    $("publishButton").disabled = false;
    $("publishButton").textContent = "Publish to YouTube";
  }
});

$("newSchedule").addEventListener("click", () => {
  $("scheduleForm").reset();
  openModal("scheduleModal");
});

$("scheduleForm").addEventListener("submit", event => {
  event.preventDefault();

  const title = $("scheduleTitle").value.trim();
  const date = $("scheduleDate").value;
  const platform = $("schedulePlatform").value;

  if (!title || !date || new Date(date).getTime() <= Date.now()) {
    toast("Choose a future date and time.");
    return;
  }

  state.schedules.push({
    id: crypto.randomUUID(),
    title,
    date,
    platform,
    createdAt: new Date().toISOString()
  });

  state.schedules.sort((a, b) => new Date(a.date) - new Date(b.date));

  saveState();
  addActivity(`Planned "${title}" for ${new Date(date).toLocaleString()}`);
  closeModal("scheduleModal");
  renderAll();
  toast("Publishing plan saved in this browser.");
});

function deleteVideo(id) {
  if (!confirm("Remove this video record from your library?")) return;

  state.videos = state.videos.filter(video => video.id !== id);
  saveState();
  renderAll();
  toast("Video record removed.");
}

function deleteSchedule(id) {
  state.schedules = state.schedules.filter(item => item.id !== id);
  saveState();
  renderAll();
  toast("Plan removed.");
}

function renderLibrary() {
  const grid = $("libraryGrid");

  if (!state.videos.length) {
    grid.innerHTML = `<div class="empty-state"><span>▤</span><h3>Your library is empty</h3><p>Videos you publish through this browser will appear here.</p></div>`;
    return;
  }

  grid.innerHTML = state.videos.map(video => `
    <article class="video-card">
      <div class="video-card-art">▶</div>
      <div class="video-card-body">
        <strong>${escapeHTML(video.title)}</strong>
        <small>${escapeHTML(video.platform || "Video")} · ${formatBytes(video.size || 0)}</small>
        <small>${new Date(video.publishedAt || Date.now()).toLocaleDateString()}</small>
        <div class="video-card-actions">
          ${video.url ? `<a href="${escapeHTML(video.url)}" target="_blank" rel="noopener noreferrer">Open video</a>` : ""}
          <button class="text-danger" data-delete-video="${escapeHTML(video.id)}">Remove</button>
        </div>
      </div>
    </article>
  `).join("");

  grid.querySelectorAll("[data-delete-video]").forEach(button => {
    button.addEventListener("click", () => deleteVideo(button.dataset.deleteVideo));
  });
}

function renderSchedules() {
  const container = $("scheduleList");

  if (!state.schedules.length) {
    container.innerHTML = `<div class="empty-state"><span>◷</span><h3>No planned posts</h3><p>Create a publishing plan to organize your upcoming content.</p></div>`;
    return;
  }

  container.innerHTML = state.schedules.map(item => `
    <article class="schedule-item">
      <div class="schedule-date">
        <strong>${new Date(item.date).toLocaleDateString(undefined, { day: "2-digit" })}</strong>
        <span>${new Date(item.date).toLocaleDateString(undefined, { month: "short" })}</span>
      </div>
      <div class="schedule-details">
        <strong>${escapeHTML(item.title)}</strong>
        <span>${new Date(item.date).toLocaleString()} · ${escapeHTML(item.platform)}</span>
        <small>Saved plan — not automatically published</small>
      </div>
      <button class="text-danger" data-delete-schedule="${escapeHTML(item.id)}">Remove</button>
    </article>
  `).join("");

  container.querySelectorAll("[data-delete-schedule]").forEach(button => {
    button.addEventListener("click", () => deleteSchedule(button.dataset.deleteSchedule));
  });
}

function renderActivity() {
  const container = $("activityList");
  const items = state.activity || [];

  if (!items.length) {
    container.innerHTML = `<div class="empty-note">Your recent activity will appear here.</div>`;
    return;
  }

  container.innerHTML = items.slice(0, 7).map(item => `
    <div class="activity-item">
      <span class="activity-dot"></span>
      <div><strong>${escapeHTML(item.message)}</strong><small>${new Date(item.date).toLocaleString()}</small></div>
    </div>
  `).join("");
}

function renderStats() {
  $("totalVideos").textContent = state.videos.length;
  $("scheduledPosts").textContent = state.schedules.length;
  $("publishedPosts").textContent = state.published.length;

  $("analyticsVideos").textContent = state.videos.length;
  $("analyticsPublished").textContent = state.published.length;
  $("analyticsScheduled").textContent = state.schedules.length;
}

function renderAll() {
  renderStats();
  renderLibrary();
  renderSchedules();
  renderActivity();
  $("workspaceInput").value = state.workspace;
  document.querySelector(".workspace-name").textContent = state.workspace;
}

$("saveSettings").addEventListener("click", () => {
  state.workspace = $("workspaceInput").value.trim() || defaultState.workspace;
  saveState();
  renderAll();
  toast("Workspace settings saved.");
});

$("clearAdminKey").addEventListener("click", () => {
  sessionStorage.removeItem(ADMIN_KEY_STORAGE);
  toast("Saved publishing key cleared from this browser session.");
});

$("todayLabel").textContent = new Date().toLocaleDateString(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric"
});

renderAll();
checkYouTubeConnection();
