
/* =====================================
   PULSE AI — YOUTUBE WORKER
   Version 0.3.0
   OAuth + Resumable Upload Sessions
===================================== */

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
  return Response.json(data, { status });
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function page(title, message) {
  return new Response(
    `<!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>${escapeHTML(title)} — PULSE AI</title>
      <style>
        body {
          background:#09090d;
          color:white;
          font-family:Arial,sans-serif;
          display:grid;
          place-items:center;
          min-height:100vh;
          margin:0;
          text-align:center;
        }
        main {
          max-width:440px;
          padding:35px;
          background:#15151d;
          border:1px solid #29293a;
          border-radius:18px;
        }
        h1 { color:#a78bfa; }
        a { color:#a78bfa; }
        p { line-height:1.6; overflow-wrap:anywhere; }
      </style>
    </head>
    <body>
      <main>
        <h1>${escapeHTML(title)}</h1>
        <p>${escapeHTML(message)}</p>
        <a href="/">Return to PULSE AI</a>
      </main>
    </body>
    </html>`,
    {
      headers: {
        "Content-Type": "text/html;charset=UTF-8"
      }
    }
  );
}

/* =====================================
   YOUTUBE OAUTH
===================================== */

async function startYouTubeAuth(env) {
  if (
    !env.YOUTUBE_CLIENT_ID ||
    !env.YOUTUBE_CLIENT_SECRET ||
    !env.PULSE_AI_TOKENS
  ) {
    return json({
      success: false,
      message: "YouTube OAuth configuration is incomplete."
    }, 500);
  }

  const state = crypto.randomUUID();

  await env.PULSE_AI_TOKENS.put(
    `oauth_state:${state}`,
    "valid",
    { expirationTtl: 600 }
  );

  const params = new URLSearchParams({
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
  });

  return Response.redirect(
    `${GOOGLE_AUTH_URL}?${params.toString()}`,
    302
  );
}

async function handleYouTubeCallback(request, env) {
  const url = new URL(request.url);

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  if (error) {
    return page(
      "Authorization cancelled",
      "YouTube authorization was not completed."
    );
  }

  if (!code || !state) {
    return page(
      "Authorization failed",
      "Google did not provide the required authorization details."
    );
  }

  const stateKey = `oauth_state:${state}`;
  const savedState = await env.PULSE_AI_TOKENS.get(stateKey);

  if (!savedState) {
    return page(
      "Invalid session",
      "Your authorization session expired or is invalid. Please try again."
    );
  }

  await env.PULSE_AI_TOKENS.delete(stateKey);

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
    return page(
      "Connection failed",
      `Google token exchange failed. HTTP ${tokenResponse.status}. ${tokens.error_description || tokens.error || "Unknown error."}`
    );
  }

  const previous = await env.PULSE_AI_TOKENS.get(
    TOKEN_KEY,
    "json"
  );

  if (!tokens.refresh_token && previous?.refresh_token) {
    tokens.refresh_token = previous.refresh_token;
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

  if (!channelResponse.ok) {
    const apiError = channelData.error || {};
    const reason = apiError.errors?.[0]?.reason || "Unknown";

    return page(
      "Channel lookup failed",
      `YouTube API error: HTTP ${channelResponse.status}. ${apiError.message || "No additional details provided."} Reason: ${reason}`
    );
  }

  const channel = channelData.items?.[0];

  if (!channel) {
    return page(
      "No YouTube channel found",
      "Google authorization succeeded, but no YouTube channel was returned."
    );
  }

  const connection = {
    connected: true,
    channelId: channel.id,
    channelTitle: channel.snippet?.title || "YouTube Channel",
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || null,
    expires_at: Date.now() + (tokens.expires_in * 1000),
    connected_at: new Date().toISOString()
  };

  await env.PULSE_AI_TOKENS.put(
    TOKEN_KEY,
    JSON.stringify(connection)
  );

  return page(
    "YouTube connected!",
    `Your channel "${connection.channelTitle}" is now connected to PULSE AI.`
  );
}

/* =====================================
   ACCESS TOKEN REFRESH
===================================== */

async function getYouTubeConnection(env) {
  const connection = await env.PULSE_AI_TOKENS.get(
    TOKEN_KEY,
    "json"
  );

  if (!connection?.connected || !connection.refresh_token) {
    throw new Error("YouTube is not connected. Reconnect your channel.");
  }

  // Refresh shortly before expiry.
  if (
    connection.expires_at &&
    connection.expires_at > Date.now() + 300000
  ) {
    return connection;
  }

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      client_id: env.YOUTUBE_CLIENT_ID,
      client_secret: env.YOUTUBE_CLIENT_SECRET,
      refresh_token: connection.refresh_token,
      grant_type: "refresh_token"
    })
  });

  const refreshed = await response.json();

  if (!response.ok || !refreshed.access_token) {
    throw new Error(
      refreshed.error_description ||
      refreshed.error ||
      "Unable to refresh YouTube access."
    );
  }

  connection.access_token = refreshed.access_token;
  connection.expires_at =
    Date.now() + (refreshed.expires_in * 1000);

  await env.PULSE_AI_TOKENS.put(
    TOKEN_KEY,
    JSON.stringify(connection)
  );

  return connection;
}

/* =====================================
   CREATE RESUMABLE UPLOAD SESSION
===================================== */

async function createUploadSession(request, env) {
  if (!env.PULSE_ADMIN_KEY) {
    return json({
      success: false,
      message: "Upload security key is not configured."
    }, 500);
  }

  const suppliedKey = request.headers.get("X-Pulse-Admin-Key");

  if (
    !suppliedKey ||
    suppliedKey !== env.PULSE_ADMIN_KEY
  ) {
    return json({
      success: false,
      message: "Unauthorized upload request."
    }, 401);
  }

  let input;

  try {
    input = await request.json();
  } catch {
    return json({
      success: false,
      message: "Invalid JSON request."
    }, 400);
  }

  const title = String(input.title || "").trim();
  const description = String(input.description || "");
  const mimeType = String(input.mimeType || "");
  const fileSize = Number(input.fileSize);
  const privacyStatus = input.privacyStatus || "private";

  if (!title || title.length > 100) {
    return json({
      success: false,
      message: "Enter a video title between 1 and 100 characters."
    }, 400);
  }

  if (
    !mimeType.startsWith("video/") ||
    !Number.isSafeInteger(fileSize) ||
    fileSize <= 0
  ) {
    return json({
      success: false,
      message: "A valid video file and size are required."
    }, 400);
  }

  if (!["private", "unlisted", "public"].includes(privacyStatus)) {
    return json({
      success: false,
      message: "Invalid privacy setting."
    }, 400);
  }

  let connection;

  try {
    connection = await getYouTubeConnection(env);
  } catch (error) {
    return json({
      success: false,
      message: error.message
    }, 401);
  }

  const metadata = {
    snippet: {
      title,
      description: description.slice(0, 5000)
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: false
    }
  };

  const youtubeResponse = await fetch(
    `${YOUTUBE_UPLOAD_API}?uploadType=resumable&part=snippet,status`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${connection.access_token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mimeType,
        "X-Upload-Content-Length": String(fileSize)
      },
      body: JSON.stringify(metadata)
    }
  );

  if (!youtubeResponse.ok) {
    const errorText = await youtubeResponse.text();

    return json({
      success: false,
      message: "YouTube could not create the upload session.",
      youtube_status: youtubeResponse.status,
      details: errorText.slice(0, 1500)
    }, 502);
  }

  const uploadUrl = youtubeResponse.headers.get("Location");

  if (!uploadUrl) {
    return json({
      success: false,
      message: "YouTube did not return an upload session URL."
    }, 502);
  }

  return json({
    success: true,
    message: "YouTube upload session created.",
    uploadUrl,
    channelTitle: connection.channelTitle
  });
}

/* =====================================
   MAIN ROUTER
===================================== */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // HEALTH
    if (url.pathname === "/api/health") {
      return json({
        success: true,
        application: "PULSE AI",
        version: "0.3.0",
        status: "online"
      });
    }

    // DIAGNOSTIC
    if (url.pathname === "/api/diagnostic") {
      return json({
        client_id_found: Boolean(env.YOUTUBE_CLIENT_ID),
        client_secret_found: Boolean(env.YOUTUBE_CLIENT_SECRET),
        kv_binding_found: Boolean(env.PULSE_AI_TOKENS),
        admin_key_found: Boolean(env.PULSE_ADMIN_KEY),
        status: "diagnostic_complete"
      });
    }

    // START OAUTH
    if (
      url.pathname === "/api/auth/youtube" &&
      request.method === "GET"
    ) {
      return startYouTubeAuth(env);
    }

    // OAUTH CALLBACK
    if (
      url.pathname === "/api/auth/youtube/callback" &&
      request.method === "GET"
    ) {
      return handleYouTubeCallback(request, env);
    }

    // CREATE YOUTUBE UPLOAD SESSION
    if (
      url.pathname === "/api/youtube/upload-session" &&
      request.method === "POST"
    ) {
      return createUploadSession(request, env);
    }

    // UNKNOWN API ROUTE
    if (url.pathname.startsWith("/api/")) {
      return json({
        success: false,
        message: "API endpoint not found."
      }, 404);
    }

    // FRONTEND
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("PULSE AI backend online.");
  }
};
