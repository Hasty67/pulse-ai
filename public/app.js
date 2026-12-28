
/* =====================================
   PULSE AI — FRONTEND APPLICATION
   Version 0.3.1
   YouTube Publishing Studio
===================================== */

const API_BASE = "/api";
const STORAGE_KEY = "pulse_ai_v1";

let state = loadState();
let activeVideoUrl = null;
let uploadInProgress = false;

function loadState() {
  const defaults = {
    videos: [],
    schedules: [],
    published: [],
    workspace: "My Creator Workspace",
    youtubeConnected: false
  };

  try {
    return {
      ...defaults,
      ...JSON.parse(localStorage.getItem(STORAGE_KEY))
    };
  } catch {
    return defaults;
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    videos: state.videos.map(({id,title,fileName,createdAt}) => ({
      id, title, fileName, createdAt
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
  if (!element) return;

  element.textContent = message;
  element.classList.add("show");

  clearTimeout(toast.timer);

  toast.timer = setTimeout(() => {
    element.classList.remove("show");
  }, 3000);
}

/* =====================================
   NAVIGATION
===================================== */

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

/* =====================================
   MODALS
===================================== */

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

/* =====================================
   YOUTUBE CONNECTION
===================================== */

function connectYouTube() {
  // The Worker redirects directly to Google's authorization page.
  window.location.href = `${API_BASE}/auth/youtube`;
}

document.getElementById("connectYoutube")
  .addEventListener("click", connectYouTube);

function updateYouTubeDisplay() {
  const status = state.youtubeConnected
    ? "Connected"
    : "Connection status not verified";

  document.getElementById("youtubeStatus").textContent = status;

  document.getElementById("youtubeConnectionLabel").textContent =
    status;

  document.getElementById("uploadChannelStatus").textContent =
    status;

  document.getElementById("youtubeIndicator").style.background =
    state.youtubeConnected ? "#32cf91" : "#606070";
}

/*
  The current Worker does not yet have a public connection-status
  endpoint. Do not assume the channel is connected based only on
  a browser-local flag.
*/

/* =====================================
   VIDEO FILE SELECTION
===================================== */

const videoFileInput = document.getElementById("videoFile");
const videoPreview = document.getElementById("videoPreview");
const selectedFileName = document.getElementById("selectedFileName");

videoFileInput.addEventListener("change", () => {
  const file = videoFileInput.files[0];

  if (activeVideoUrl) {
    URL.revokeObjectURL(activeVideoUrl);
    activeVideoUrl = null;
  }

  if (!file) {
    selectedFileName.textContent = "No video selected";
    videoPreview.hidden = true;
    videoPreview.removeAttribute("src");
    return;
  }

  if (!file.type.startsWith("video/")) {
    toast("Please select a valid video file.");
    videoFileInput.value = "";
    return;
  }

  activeVideoUrl = URL.createObjectURL(file);

  videoPreview.src = activeVideoUrl;
  videoPreview.hidden = false;

  selectedFileName.textContent =
    `${file.name} · ${(file.size / (1024 * 1024)).toFixed(2)} MB`;

  if (!document.getElementById("videoTitle").value) {
    document.getElementById("videoTitle").value =
      file.name.replace(/\.[^/.]+$/, "");
  }
});

/* =====================================
   UPLOAD MODAL BUTTONS
===================================== */

document.getElementById("uploadBtn").onclick =
document.getElementById("quickUpload").onclick =
document.getElementById("libraryUpload").onclick = () => {
  resetUploadInterface();
  openModal("uploadModal");
};

function resetUploadInterface() {
  document.getElementById("uploadResult").textContent = "";

  document.getElementById("uploadProgressContainer").hidden = true;

  document.getElementById("uploadProgress").value = 0;

  document.getElementById("uploadProgressPercent").textContent = "0%";

  document.getElementById("uploadProgressLabel").textContent =
    "Preparing upload...";

  document.getElementById("publishVideoBtn").disabled = false;
}

/* =====================================
   ADMIN KEY
===================================== */

function getAdminKey() {
  let key = sessionStorage.getItem("pulse_admin_key");

  if (!key) {
    key = prompt(
      "Enter your PULSE AI admin key to authorize this upload:"
    );

    if (!key || !key.trim()) {
      throw new Error("Upload cancelled. Admin key required.");
    }

    key = key.trim();

    // Kept only for this browser tab session.
    sessionStorage.setItem("pulse_admin_key", key);
  }

  return key;
}

/* =====================================
   CREATE YOUTUBE UPLOAD SESSION
===================================== */

async function createYouTubeUploadSession(file, metadata) {
  const adminKey = getAdminKey();

  const response = await fetch(
    `${API_BASE}/youtube/upload-session`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Pulse-Admin-Key": adminKey
      },
      body: JSON.stringify({
        title: metadata.title,
        description: metadata.description,
        mimeType: file.type,
        fileSize: file.size,
        privacyStatus: metadata.privacyStatus
      })
    }
  );

  const result = await response.json();

  if (!response.ok || !result.success) {
    if (response.status === 401) {
      sessionStorage.removeItem("pulse_admin_key");
    }

    throw new Error(
      result.message || "Could not create YouTube upload session."
    );
  }

  return result;
}

/* =====================================
   TRANSFER VIDEO TO YOUTUBE
===================================== */

function transferVideoToYouTube(uploadUrl, file) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    xhr.open("PUT", uploadUrl, true);

    xhr.setRequestHeader(
      "Content-Type",
      file.type || "application/octet-stream"
    );

    xhr.upload.addEventListener("progress", event => {
      if (!event.lengthComputable) return;

      const percentage = Math.round(
        (event.loaded / event.total) * 100
      );

      document.getElementById("uploadProgress").value = percentage;

      document.getElementById("uploadProgressPercent").textContent =
        `${percentage}%`;

      document.getElementById("uploadProgressLabel").textContent =
        "Uploading video...";
    });

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const result = JSON.parse(xhr.responseText);

          if (!result.id) {
            reject(
              new Error("YouTube responded without a video ID.")
            );
            return;
          }

          resolve(result);
        } catch {
          reject(
            new Error("YouTube returned an unreadable response.")
          );
        }
      } else {
        reject(
          new Error(
            `YouTube upload failed with HTTP ${xhr.status}.`
          )
        );
      }
    };

    xhr.onerror = () => {
      reject(
        new Error(
          "Network or browser security error during YouTube upload."
        )
      );
    };

    xhr.onabort = () => {
      reject(new Error("Video upload was cancelled."));
    };

    xhr.send(file);
  });
}

/* =====================================
   PUBLISH VIDEO
===================================== */

document.getElementById("uploadForm")
  .addEventListener("submit", async event => {

    event.preventDefault();

    if (uploadInProgress) return;

    const file = videoFileInput.files[0];

    const title =
      document.getElementById("videoTitle").value.trim();

    const description =
      document.getElementById("videoDescription").value.trim();

    const privacyStatus =
      document.getElementById("videoPrivacy").value;

    if (!file || !title) {
      toast("Select a video and enter a title.");
      return;
    }

    if (!file.type.startsWith("video/")) {
      toast("Please select a valid video.");
      return;
    }

    if (file.size <= 0) {
      toast("The selected video is empty.");
      return;
    }

    uploadInProgress = true;

    const button = document.getElementById("publishVideoBtn");
    const resultBox = document.getElementById("uploadResult");

    button.disabled = true;
    button.textContent = "Preparing upload...";

    document.getElementById("uploadProgressContainer").hidden = false;

    resultBox.textContent = "";

    try {
      // STEP 1: Request a resumable YouTube upload session.
      const session = await createYouTubeUploadSession(file, {
        title,
        description,
        privacyStatus
      });

      document.getElementById("uploadProgressLabel").textContent =
        "Uploading to YouTube...";

      button.textContent = "Uploading...";

      // STEP 2: Transfer video directly to YouTube.
      const uploaded = await transferVideoToYouTube(
        session.uploadUrl,
        file
      );

      const videoUrl =
        `https://www.youtube.com/watch?v=${encodeURIComponent(uploaded.id)}`;

      // STEP 3: Save local publishing record.
      state.published.push({
        id: uploaded.id,
        title,
        videoUrl,
        privacyStatus,
        publishedAt: new Date().toISOString()
      });

      // Save a metadata-only library record.
      state.videos.push({
        id: crypto.randomUUID(),
        title,
        fileName: file.name,
        createdAt: new Date().toISOString()
      });

      saveState();
      renderDashboard();
      renderLibrary();

      document.getElementById("uploadProgress").value = 100;

      document.getElementById("uploadProgressPercent").textContent =
        "100%";

      document.getElementById("uploadProgressLabel").textContent =
        "Upload completed!";

      resultBox.innerHTML = `
        <div style="color:#32cf91;font-weight:700;">
          ✓ Video uploaded successfully!
        </div>
        <p>Your video has been sent to YouTube.</p>
        <a href="${videoUrl}" target="_blank" rel="noopener noreferrer">
          Open your YouTube video ↗
        </a>
      `;

      button.textContent = "Published successfully";

      toast("Your video was uploaded to YouTube!");

    } catch (error) {
      console.error("PULSE upload error:", error);

      resultBox.textContent =
        error.message || "Something went wrong during upload.";

      button.textContent = "Try again";

      toast("Upload failed. Check the error message.");
    } finally {
      uploadInProgress = false;
      button.disabled = false;

      if (button.textContent === "Published successfully") {
        button.disabled = true;
      }
    }
  });

/* =====================================
   VIDEO LIBRARY
===================================== */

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

  container.innerHTML = state.videos.map(video => `
    <div class="video-card">
      <div class="empty-icon">▶</div>
      <div class="video-card-info">
        <strong>${escapeHTML(video.title)}</strong>
        <p>${escapeHTML(video.fileName || "Published video")}</p>
        <button data-delete-video="${escapeHTML(video.id)}">
          Delete video
        </button>
      </div>
    </div>
  `).join("");

  container.querySelectorAll("[data-delete-video]").forEach(button => {
    button.addEventListener("click", () => {
      const id = button.dataset.deleteVideo;

      state.videos = state.videos.filter(v => v.id !== id);

      saveState();
      renderLibrary();
      renderDashboard();

      toast("Video removed from your library.");
    });
  });
}

/* =====================================
   SCHEDULING
===================================== */

document.getElementById("scheduleBtn").addEventListener("click", () => {
  updateScheduleOptions();
  openModal("scheduleModal");
});

function updateScheduleOptions() {
  const select = document.getElementById("scheduleVideo");

  select.innerHTML =
    `<option value="">Choose a video</option>` +
    state.videos.map(video => `
      <option value="${escapeHTML(video.id)}">
        ${escapeHTML(video.title)}
      </option>
    `).join("");
}

document.getElementById("scheduleForm")
  .addEventListener("submit", event => {

    event.preventDefault();

    const videoId =
      document.getElementById("scheduleVideo").value;

    const date =
      document.getElementById("scheduleDate").value;

    const platform =
      document.getElementById("schedulePlatform").value;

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

  container.innerHTML = [...state.schedules]
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .map(item => `
      <div class="activity-item">
        <div class="activity-symbol">◷</div>
        <div class="activity-copy">
          <strong>${escapeHTML(item.title)}</strong>
          <span>
            ${escapeHTML(item.platform)} ·
            ${new Date(item.date).toLocaleString()}
          </span>
        </div>
        <span class="coming-soon">${escapeHTML(item.status)}</span>
      </div>
    `).join("");
}

/* =====================================
   DASHBOARD
===================================== */

function renderDashboard() {
  document.getElementById("totalVideos").textContent =
    state.videos.length;

  document.getElementById("scheduledPosts").textContent =
    state.schedules.length;

  document.getElementById("publishedPosts").textContent =
    state.published.length;

  document.getElementById("connectedChannels").textContent =
    state.youtubeConnected ? 1 : 0;

  updateYouTubeDisplay();

  const activities = [
    ...state.schedules.map(s => ({
      title: s.title,
      description: `Scheduled for ${new Date(s.date).toLocaleString()}`,
      symbol: "◷"
    })),

    ...state.published.map(p => ({
      title: p.title,
      description: "Published to YouTube",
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

/* =====================================
   SETTINGS
===================================== */

document.getElementById("saveSettings")
  .addEventListener("click", () => {

    state.workspace =
      document.getElementById("workspaceName").value.trim() ||
      "My Creator Workspace";

    saveState();
    toast("Workspace settings saved.");
  });

document.getElementById("upgradeBtn")
  .addEventListener("click", () => {
    toast("Subscription plans are coming soon!");
  });

/* =====================================
   INITIALIZATION
===================================== */

function initialize() {
  document.getElementById("workspaceName").value =
    state.workspace;

  renderDashboard();
  renderLibrary();
  renderSchedules();

  const hash = window.location.hash.replace("#", "");

  if (document.getElementById(hash)) {
    navigate(hash);
  }
}

initialize();
