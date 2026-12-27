
/* =====================================
   PULSE AI — CLOUDFLARE WORKER
===================================== */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({
        success: true,
        application: "PULSE AI",
        version: "0.1.0",
        status: "online"
      });
    }

    if (url.pathname === "/api/auth/youtube") {
      return Response.json({
        success: false,
        message: "YouTube OAuth setup is pending."
      }, { status: 503 });
    }

    if (url.pathname.startsWith("/api/")) {
      return Response.json({
        success: false,
        message: "API endpoint not found."
      }, { status: 404 });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("PULSE AI backend online.");
  }
};
