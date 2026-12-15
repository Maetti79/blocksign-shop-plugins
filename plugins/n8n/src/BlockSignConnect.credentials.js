"use strict";

const { timingSafeEqual } = require("node:crypto");

// Private extension for a dedicated self-hosted instance. No path or grant in workflow JSON.
class BlockSignConnect {
  name = "blockSignConnect";
  displayName = "BlockSign Connect";
  properties = [{
    displayName: "Local profile secret", name: "profile", type: "string", required: true,
    typeOptions: { password: true }, default: "",
    description: "Use the profile secret configured by the operator of this n8n instance",
  }];

  async authenticate(credentials, request) {
    const expected = process.env.BLOCKSIGN_N8N_PROFILE;
    const profile = credentials.profile;
    const file = process.env.BLOCKSIGN_CONNECT_FILE;
    if (!file || !/^[a-f0-9]{64}$/.test(expected || "") || typeof profile !== "string" ||
        !/^[a-f0-9]{64}$/.test(profile) || !timingSafeEqual(Buffer.from(expected), Buffer.from(profile))) {
      throw new Error("Check the BlockSign Connect profile.");
    }
    const url = new URL(request.url || request.uri);
    const method = (request.method || "GET").toUpperCase();
    if (url.origin !== "https://blocksign.io" || url.username || url.password || url.hash ||
        !url.pathname.startsWith("/api/") || !["POST","GET"].includes(method) ||
        (request.uri && new URL(request.uri).href !== url.href) ||
        request.proxy || request.auth || request.baseURL || request.baseUrl ||
        request.skipSslCertificateValidation || request.rejectUnauthorized === false ||
        Object.keys(request.headers || {}).some(k => /^(host|authorization)$/i.test(k))) {
      throw new Error("Invalid BlockSign request.");
    }
    const { credentialFor } = await import("./connect.mjs");
    const token = credentialFor("n8n", {BLOCKSIGN_CONNECT_FILE:file});
    return {
      ...request, followRedirect: false, followAllRedirects: false, disableFollowRedirect: true, maxRedirects: 0,
      headers: { ...request.headers, Authorization: "Bearer " + await token(method, url.pathname) },
    };
  }
}

module.exports = { BlockSignConnect };
