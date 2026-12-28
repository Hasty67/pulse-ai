
/* =========================================
   PULSE AI — CLOUDFLARE WORKER
   Version 0.4.0
========================================= */

const REDIRECT_URI =
  "https://pulse-ai.gichsam67.workers.dev/api/auth/youtube/callback";

const TOKEN_KEY = "youtube:connected";

const GOOGLE_AUTH_URL =
  "https://accounts.google.com/o/oauth2/v2/auth";

const GOOGLE_TOKEN_URL =
  "https://oauth2.googleapis.com/token";

const YOUTUBE_API =
  "https://www.googleapis.com/youtube/v3";

const YOUTUBE_UPLOAD_API =
  "https://www.googleapis.com/upload/youtube/v3/videos";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
}

function html(content, status = 200) {
  return new Response(content, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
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

async function getConnection(env) {
  if (!env.PULSE_AI_TOKENS) {
    throw new Error("KV storage is not configured.");
  }

  return await env.PULSE_AI_TOKENS.get(TOKEN_KEY, "json");
}

async function saveConnection(env, connection) {
  await env.PULSE_AI_TOKENS.put(
    TOKEN_KEY,
    JSON.stringify(connection)
  );
}

async function refreshYouTubeToken(env, connection) {
  if (!connection?.refresh_token) {
    throw new Error("YouTube is disconnected. Connect your channel again.");
  }

  const body = new URLSearchParams({
    client_id: env.YOUTUBE_CLIENT_ID,
    client_secret: env.YOUTUBE_CLIENT_SECRET,
    refresh_token: connection.refresh_token,
    grant_type: "refresh_token"
  });

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body
  });

  const result = await response.json();

  if (!response.ok || !result.access_token) {
    throw new Error(
      result.error_description || result.error || "Token refresh failed."
    );
  }

  connection.access_token = result.access_token;
  connection.expires_at =
    Date.now() + (result.expires_in || 3600) * 1000;

  await saveConnection(env, connection);

  return connection;
}

async function getValidConnection(env) {
  const connection = await getConnection(env);

  if (!connection?.connected) {
    return null;
  }

  if (
    !connection.access_token ||
    !connection.expires_at ||
    connection.expires_at < Date.now() + 300000
  ) {
    return await refreshYouTubeToken(env, connection);
  }

  return connection;
}

async function startYouTubeAuth(env) {
  if (
    !env.YOUTUBE_CLIENT_ID ||
    !env.YOUTUBE_CLIENT_SECRET ||
    !env.PULSE_AI_TOKENS
  ) {
    return json({
      error: "YouTube OAuth or KV configuration is missing."
    }, 500);
  }

  const state = crypto.randomUUID();

  await env.PULSE_AI_TOKENS.put(
    `oauth_state:${state}`,
    "valid",
    { expirationTtl: 600 }
  );

  const url = new URL(GOOGLE_AUTH_URL);

  url.search = new URLSearchParams({
    client_id: env.YOUTUBE_CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: [
      "https://www.googleapis.com/auth/youtube.upload",
      "https://www.googleapis.com/auth/youtube.readonly"
    ].join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state
  }).toString();

  return Response.redirect(url.toString(), 302);
}

async function handleYouTubeCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  if (error) {
    return html(`<h2>YouTube connection cancelled</h2>
      <p>${escapeHTML(error)}</p>
      <a href="/">Return to PULSE AI</a>`, 400);
  }

  if (!code || !state) {
    return html("<h2>Missing OAuth code or state.</h2>", 400);
  }

  const stateKey = `oauth_state:${state}`;
  const validState = await env.PULSE_AI_TOKENS.get(stateKey);

  if (!validState) {
    return html("<h2>Invalid or expired security state. Try again.</h2>", 400);
  }

  await env.PULSE_AI_TOKENS.delete(stateKey);

  const previous = await getConnection(env);

  const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      code,
      client_id: env.YOUTUBE_CLIENT_ID,
      client_secret: env.YOUTUBE_CLIENT_SECRET,
      redirect_uri: REDIRECT_URI,
      grant_type: "authorization_code"
    })
  });

  const tokens = await tokenResponse.json();

  if (!tokenResponse.ok || !tokens.access_token) {
    return html(
      `<h2>YouTube token exchange failed</h2>
       <p>${escapeHTML(tokens.error_description || tokens.error || "Unknown error")}</p>
       <a href="/">Return to PULSE AI</a>`,
      400
    );
  }

  const channelResponse = await fetch(
    `${YOUTUBE_API}/channels?part=snippet&mine=true`,
    {
      headers: {
        Authorization: `Bearer ${tokens.access_token}`
      }
    }
  );

  const channelData = await channelResponse.json();
  const channel = channelData.items?.[0];

  if (!channelResponse.ok || !channel) {
    return html(
      `<h2>Could not find your YouTube channel</h2>
       <p>${escapeHTML(channelData.error?.message || "No channel was returned.")}</p>
       <a href="/">Return to PULSE AI</a>`,
      400
    );
  }

  const connection = {
    connected: true,
    channelId: channel.id,
    channelTitle: channel.snippet?.title || "YouTube channel",
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || previous?.refresh_token || null,
    expires_at: Date.now() + (tokens.expires_in || 3600) * 1000,
    connected_at: new Date().toISOString()
  };

  await saveConnection(env, connection);

  return html(`
    <!doctype html>
    <html>
      <head>
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>YouTube connected — PULSE AI</title>
        <style>
          body{background:#09090f;color:#f5f5fa;font:16px Arial;
          display:grid;place-items:center;min-height:90vh}
          main{background:#171725;padding:36px;border-radius:18px;
          max-width:440px;text-align:center}
          a{color:#a88aff}
        </style>
      </head>
      <body>
        <main>
          <h1>YouTube connected!</h1>
          <p>Your channel <strong>${escapeHTML(connection.channelTitle)}</strong>
          is now connected to PULSE AI.</p>
          <a href="/">Return to PULSE AI</a>
        </main>
      </body>
    </html>
  `);
}

async function youtubeStatus(env) {
  try {
    const connection = await getValidConnection(env);

    if (!connection) {
      return json({ connected: false });
    }

    return json({
      connected: true,
      channelTitle: connection.channelTitle,
      channelId: connection.channelId,
      connectedAt: connection.connected_at
    });
  } catch (error) {
    return json({
      connected: false,
      error: error.message
    }, 500);
  }
}

async function createUploadSession(request, env) {
  if (!env.PULSE_ADMIN_KEY) {
    return json({ error: "Publishing key is not configured." }, 500);
  }

  const suppliedKey = request.headers.get("X-Pulse-Admin-Key");

  if (!suppliedKey || suppliedKey !== env.PULSE_ADMIN_KEY) {
    return json({ error: "Invalid publishing key." }, 401);
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON request." }, 400);
  }

  const title = String(body.title || "").trim();
  const description = String(body.description || "");
  const mimeType = String(body.mimeType || "");
  const fileSize = Number(body.fileSize);
  const privacyStatus = String(body.privacyStatus || "private");

  if (!title || title.length > 100) {
    return json({ error: "Title is required and must be 100 characters or fewer." }, 400);
  }

  if (!mimeType.startsWith("video/")) {
    return json({ error: "Please select a valid video file." }, 400);
  }

  if (!Number.isSafeInteger(fileSize) || fileSize <= 0) {
    return json({ error: "Invalid video file size." }, 400);
  }

  if (!["private", "unlisted", "public"].includes(privacyStatus)) {
    return json({ error: "Invalid privacy setting." }, 400);
  }

  let connection;

  try {
    connection = await getValidConnection(env);
  } catch (error) {
    return json({ error: error.message }, 401);
  }

  if (!connection) {
    return json({ error: "Connect YouTube before publishing." }, 401);
  }

  const metadata = {
    snippet: {
      title,
      description,
      categoryId: "22"
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: false
    }
  };

  const response = await fetch(
    `${YOUTUBE_UPLOAD_API}?uploadType=resumable&part=snippet,status`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${connection.access_token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(fileSize),
        "X-Upload-Content-Type": mimeType
      },
      body: JSON.stringify(metadata)
    }
  );

  if (!response.ok) {
    const error = await response.text();
    return json({
      error: "YouTube could not create an upload session.",
      details: error.slice(0, 1200)
    }, response.status);
  }

  const uploadUrl = response.headers.get("Location");

  if (!uploadUrl) {
    return json({ error: "YouTube did not return an upload URL." }, 502);
  }

  return json({
    success: true,
    uploadUrl,
    channelTitle: connection.channelTitle
  });
}

async function disconnectYouTube(request, env) {
  if (!env.PULSE_ADMIN_KEY ||
      request.headers.get("X-Pulse-Admin-Key") !== env.PULSE_ADMIN_KEY) {
    return json({ error: "Invalid publishing key." }, 401);
  }

  await env.PULSE_AI_TOKENS.delete(TOKEN_KEY);
  return json({ success: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/health") {
      return json({
        status: "ok",
        app: "PULSE AI",
        version: "0.4.0"
      });
    }

    if (path === "/api/diagnostic") {
      return json({
        youtubeClientId: Boolean(env.YOUTUBE_CLIENT_ID),
        youtubeClientSecret: Boolean(env.YOUTUBE_CLIENT_SECRET),
        kv: Boolean(env.PULSE_AI_TOKENS),
        adminKey: Boolean(env.PULSE_ADMIN_KEY)
      });
    }

    if (path === "/api/auth/youtube" && request.method === "GET") {
      return startYouTubeAuth(env);
    }

    if (path === "/api/auth/youtube/callback" && request.method === "GET") {
      return handleYouTubeCallback(request, env);
    }

    if (path === "/api/youtube/status" && request.method === "GET") {
      return youtubeStatus(env);
    }

    if (path === "/api/youtube/upload-session" && request.method === "POST") {
      return createUploadSession(request, env);
    }

    if (path === "/api/youtube/disconnect" && request.method === "POST") {
      return disconnectYouTube(request, env);
    }

    if (path.startsWith("/api/")) {
      return json({ error: "API route not found." }, 404);
    }

    return env.ASSETS.fetch(request);
  }
};
