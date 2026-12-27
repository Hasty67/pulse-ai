
/* =====================================
   PULSE AI — YOUTUBE OAUTH WORKER
   Version 0.2.1 — Diagnostic enabled
===================================== */

const REDIRECT_URI =
  "https://pulse-ai.gichsam67.workers.dev/api/auth/youtube/callback";

const TOKEN_KEY = "youtube:connected";

const GOOGLE_AUTH_URL =
  "https://accounts.google.com/o/oauth2/v2/auth";

const GOOGLE_TOKEN_URL =
  "https://oauth2.googleapis.com/token";

function json(data, status = 200) {
  return Response.json(data, { status });
}

function page(title, message) {
  return new Response(
    `<!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>${title} — PULSE AI</title>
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
      </style>
    </head>
    <body>
      <main>
        <h1>${title}</h1>
        <p>${message}</p>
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

async function startYouTubeAuth(env) {
  if (!env.YOUTUBE_CLIENT_ID ||
      !env.YOUTUBE_CLIENT_SECRET ||
      !env.PULSE_AI_TOKENS) {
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
      "Google could not complete the token exchange. Please try again."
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
    "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
    {
      headers: {
        Authorization: `Bearer ${tokens.access_token}`
      }
    }
  );

  const channelData = await channelResponse.json();

  if (!channelResponse.ok) {
    return page(
      "Channel lookup failed",
      "Authorization succeeded, but PULSE AI could not retrieve your channel details."
    );
  }

  const channel = channelData.items?.[0];

  const connection = {
    connected: true,
    channelId: channel?.id || null,
    channelTitle: channel?.snippet?.title || "YouTube Channel",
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return json({
        success: true,
        application: "PULSE AI",
        version: "0.2.1",
        status: "online"
      });
    }

    // SAFE CONFIGURATION DIAGNOSTIC
    if (url.pathname === "/api/diagnostic") {
      return json({
        client_id_found: Boolean(env.YOUTUBE_CLIENT_ID),
        client_secret_found: Boolean(env.YOUTUBE_CLIENT_SECRET),
        kv_binding_found: Boolean(env.PULSE_AI_TOKENS),
        status: "diagnostic_complete"
      });
    }

    if (
      url.pathname === "/api/auth/youtube" &&
      request.method === "GET"
    ) {
      return startYouTubeAuth(env);
    }

    if (
      url.pathname === "/api/auth/youtube/callback" &&
      request.method === "GET"
    ) {
      return handleYouTubeCallback(request, env);
    }

    if (url.pathname.startsWith("/api/")) {
      return json({
        success: false,
        message: "API endpoint not found."
      }, 404);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("PULSE AI backend online.");
  }
};
