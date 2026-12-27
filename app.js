
/* =====================================
   PULSE AI — FRONTEND APPLICATION
===================================== */

const API_BASE = "/api";

const STORAGE_KEY = "pulse_ai_v1";

let state = loadState();
let objectUrls = [];

function loadState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {
      videos: [],
      schedules: [],
      published: [],
      workspace: "My Creator Workspace",
      youtubeConnected: false
    };
  } catch {
    return {
      videos: [],
      schedules: [],
      published: [],
      workspace: "My Creator Workspace",
      youtubeConnected: false
    };
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    videos: state.videos.map(({id,title,fileName,createdAt}) => ({
      id,title,fileName,createdAt
    })),
    schedules: state.schedules,
    published: state.published,
    workspace: state.workspace,
    youtubeConnected: state.youtubeConnected
  }));
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&":"&amp;",
    "<":"&lt;",
    ">":"&gt;",
    '"':"&quot;",
    "'":"&#039;"
  })[char]);
}

function toast(message) {
  const element = document.getElementById("toast");
  element.textContent = message;
  element.classList.add("show");

  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    element.classList.remove("show");
  }, 2800);
}

/* NAVIGATION */

function navigate(page) {
  const target = document.getElementById(page);

  if (!target) return;

  document.querySelectorAll(".page").forEach(el => {
    el.classList.remove("active-page");
  });

  target.classList.add("active-page");

  document.querySelectorAll(".nav-link").forEach(link => {
    link.classList.toggle("active", link.dataset.page === page);
  });

  document.getElementById("breadcrumbName").textContent =
    page.charAt(0).toUpperCase() + page.slice(1);

  document.getElementById("sidebar").classList.remove("open");

  if (page === "library") renderLibrary();
  if (page === "schedule") renderSchedules();
  if (page === "dashboard") renderDashboard();

  window.location.hash = page;
}

document.querySelectorAll(".nav-link").forEach(link => {
  link.addEventListener("click", event => {
    event.preventDefault();
    navigate(link.dataset.page);
  });
});

document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => {
    navigate(button.dataset.go);
  });
});

document.getElementById("menuBtn").addEventListener("click", () => {
  document.getElementById("sidebar").classList.toggle("open");
});

/* MODALS */

function openModal(id) {
  document.getElementById(id).classList.add("show");
}

function closeModal(id) {
  document.getElementById(id).classList.remove("show");
}

document.querySelectorAll("[data-close]").forEach(button => {
  button.addEventListener("click", () => {
    closeModal(button.dataset.close);
  });
});

document.querySelectorAll(".modal-overlay").forEach(overlay => {
  overlay.addEventListener("click", event => {
    if (event.target === overlay) {
      overlay.classList.remove("show");
    }
  });
});

/* VIDEO UPLOAD */

const uploadModal = document.getElementById("uploadModal");

document.getElementById("uploadBtn").onclick =
document.getElementById("quickUpload").onclick =
document.getElementById("libraryUpload").onclick = () => {
  openModal("uploadModal");
};

document.getElementById("uploadForm").addEventListener("submit", event => {
  event.preventDefault();

  const title = document.getElementById("videoTitle").value.trim();
  const file = document.getElementById("videoFile").files[0];

  if (!file || !title) return;

  if (!file.type.startsWith("video/")) {
    toast("Please select a valid video.");
    return;
  }

  const id = crypto.randomUUID();

  state.videos.push({
    id,
    title,
    fileName: file.name,
    createdAt: new Date().toISOString(),
    file
  });

  objectUrls.push(URL.createObjectURL(file));

  saveState();
  renderDashboard();
  renderLibrary();

  event.target.reset();
  closeModal("uploadModal");

  toast("Video added to your current session!");
});

function renderLibrary() {
  const container = document.getElementById("videoLibrary");

  if (!state.videos.length) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">▣</div>
        <h3>Your library is empty</h3>
        <p>Upload your first video to get started.</p>
      </div>`;
    return;
  }

  container.innerHTML = state.videos.map(video => {
    const url = video.file
      ? URL.createObjectURL(video.file)
      : "";

    return `
      <div class="video-card">
        ${url ? `<video controls preload="metadata" src="${url}"></video>` :
          `<div class="empty-icon">▶</div>`}
        <div class="video-card-info">
          <strong>${escapeHTML(video.title)}</strong>
          <p>${escapeHTML(video.fileName)}</p>
          <button data-delete-video="${video.id}">Delete video</button>
        </div>
      </div>`;
  }).join("");

  container.querySelectorAll("[data-delete-video]").forEach(button => {
    button.addEventListener("click", () => {
      const id = button.dataset.deleteVideo;

      state.videos = state.videos.filter(v => v.id !== id);
      saveState();
      renderLibrary();
      renderDashboard();
      toast("Video removed.");
    });
  });
}

/* SCHEDULING */

document.getElementById("scheduleBtn").addEventListener("click", () => {
  updateScheduleOptions();
  openModal("scheduleModal");
});

function updateScheduleOptions() {
  const select = document.getElementById("scheduleVideo");

  select.innerHTML = `<option value="">Choose a video</option>` +
    state.videos.map(video =>
      `<option value="${video.id}">${escapeHTML(video.title)}</option>`
    ).join("");
}

document.getElementById("scheduleForm").addEventListener("submit", event => {
  event.preventDefault();

  const videoId = document.getElementById("scheduleVideo").value;
  const date = document.getElementById("scheduleDate").value;
  const platform = document.getElementById("schedulePlatform").value;

  const video = state.videos.find(v => v.id === videoId);

  if (!video || !date) return;

  if (new Date(date).getTime() <= Date.now()) {
    toast("Choose a future date and time.");
    return;
  }

  state.schedules.push({
    id: crypto.randomUUID(),
    videoId,
    title: video.title,
    date,
    platform,
    status: "Planned"
  });

  saveState();
  renderSchedules();
  renderDashboard();

  event.target.reset();
  closeModal("scheduleModal");

  toast("Added to your local schedule!");
});

function renderSchedules() {
  const container = document.getElementById("scheduleList");

  if (!state.schedules.length) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">◷</div>
        <h3>No scheduled posts</h3>
        <p>Your planned publications will appear here.</p>
      </div>`;
    return;
  }

  container.innerHTML = state.schedules
    .sort((a,b) => new Date(a.date) - new Date(b.date))
    .map(item => `
      <div class="activity-item">
        <div class="activity-symbol">◷</div>
        <div class="activity-copy">
          <strong>${escapeHTML(item.title)}</strong>
          <span>${escapeHTML(item.platform)} · ${new Date(item.date).toLocaleString()}</span>
        </div>
        <span class="coming-soon">${escapeHTML(item.status)}</span>
      </div>
    `).join("");
}

/* DASHBOARD */

function renderDashboard() {
  document.getElementById("totalVideos").textContent =
    state.videos.length;

  document.getElementById("scheduledPosts").textContent =
    state.schedules.length;

  document.getElementById("publishedPosts").textContent =
    state.published.length;

  document.getElementById("connectedChannels").textContent =
    state.youtubeConnected ? 1 : 0;

  document.getElementById("youtubeStatus").textContent =
    state.youtubeConnected ? "Connected" : "Not connected";

  document.getElementById("youtubeConnectionLabel").textContent =
    state.youtubeConnected ? "Connected" : "Not connected";

  document.getElementById("youtubeIndicator").style.background =
    state.youtubeConnected ? "#32cf91" : "#606070";

  const activities = [
    ...state.schedules.map(s => ({
      title: s.title,
      description: `Scheduled for ${new Date(s.date).toLocaleString()}`,
      symbol: "◷"
    })),
    ...state.published.map(p => ({
      title: p.title,
      description: "Published successfully",
      symbol: "✓"
    })),
    ...state.videos.map(v => ({
      title: v.title,
      description: "Added to video library",
      symbol: "▣"
    }))
  ].slice(-6).reverse();

  const container = document.getElementById("activityList");

  container.innerHTML = activities.length
    ? activities.map(a => `
      <div class="activity-item">
        <div class="activity-symbol">${a.symbol}</div>
        <div class="activity-copy">
          <strong>${escapeHTML(a.title)}</strong>
          <span>${escapeHTML(a.description)}</span>
        </div>
      </div>
    `).join("")
    : `
      <div class="empty-state">
        <div class="empty-icon">◷</div>
        <h3>No activity yet</h3>
        <p>Your content activity will appear here.</p>
      </div>`;
}

/* YOUTUBE */

document.getElementById("connectYoutube").addEventListener("click", async () => {
  try {
    const response = await fetch(`${API_BASE}/auth/youtube`);

    if (!response.ok) throw new Error("YouTube integration is not configured.");

    const data = await response.json();

    if (data.url) {
      window.location.href = data.url;
    } else {
      toast("YouTube authorization is not ready yet.");
    }
  } catch (error) {
    toast(error.message || "YouTube connection unavailable.");
  }
});

/* SETTINGS */

document.getElementById("saveSettings").addEventListener("click", () => {
  state.workspace =
    document.getElementById("workspaceName").value.trim() ||
    "My Creator Workspace";

  saveState();
  toast("Workspace settings saved.");
});

document.getElementById("upgradeBtn").addEventListener("click", () => {
  toast("Subscription plans are coming soon!");
});

/* INITIALIZATION */

function initialize() {
  const hash = window.location.hash.replace("#", "");

  renderDashboard();
  renderLibrary();
  renderSchedules();

  if (document.getElementById(hash)) {
    navigate(hash);
  }
}

initialize();
