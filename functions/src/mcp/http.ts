/**
 * HTTPS entry point for the MCP connector. Firebase Hosting rewrites /mcp,
 * /oauth/register, /oauth/token and the two /.well-known documents here
 * (see firebase.json). The consent page at /oauth/authorize is part of the
 * web app.
 */
import {onRequest} from "firebase-functions/https";
import type {Request} from "firebase-functions/https";
import {logger} from "firebase-functions";
import {getApps, initializeApp} from "firebase-admin/app";
import {StreamableHTTPServerTransport} from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {consentOrigin, exchangeToken, OAuthError, publicOrigin, registerClient, SCOPE, verifyAccessToken} from "./oauth";
import {buildServer} from "./server";

if (getApps().length === 0) initializeApp();

type Response = Parameters<Parameters<typeof onRequest>[0]>[1];

/**
 * @param {Request} req - Incoming request.
 * @param {Response} res - Outgoing response.
 */
async function handle(req: Request, res: Response): Promise<void> {
  const origin = publicOrigin();
  const path = req.path.replace(/\/$/, "");
  res.set("Cache-Control", "no-store");

  if (path === "/.well-known/oauth-protected-resource" ||
      path === "/.well-known/oauth-protected-resource/mcp") {
    res.json({
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
      scopes_supported: [SCOPE],
      bearer_methods_supported: ["header"],
    });
    return;
  }
  if (path === "/.well-known/oauth-authorization-server") {
    res.json({
      issuer: origin,
      authorization_endpoint: `${consentOrigin()}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      scopes_supported: [SCOPE, "offline_access"],
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      authorization_response_iss_parameter_supported: true,
    });
    return;
  }
  if (path === "/oauth/register" && req.method === "POST") {
    res.status(201).json(registerClient(req.body));
    return;
  }
  if (path === "/oauth/token" && req.method === "POST") {
    res.json(await exchangeToken(req.body ?? {}));
    return;
  }
  if (path === "/mcp") {
    const uid = await verifyAccessToken(req.get("authorization"));
    if (!uid) {
      res.set("WWW-Authenticate",
        `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`);
      res.status(401).json({error: "invalid_token"});
      return;
    }
    // Stateless server: no sessions or server-initiated streams.
    if (req.method !== "POST") {
      res.set("Allow", "POST").status(405).end();
      return;
    }
    const server = buildServer(uid);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
    return;
  }
  res.status(404).json({error: "not_found"});
}

export const mcp = onRequest({invoker: "public", memory: "512MiB"}, async (req, res) => {
  try {
    await handle(req, res);
  } catch (err) {
    if (err instanceof OAuthError) {
      res.status(400).json({error: err.code, error_description: err.message});
      return;
    }
    logger.error("mcp request failed", err);
    if (!res.headersSent) res.status(500).json({error: "server_error"});
  }
});
