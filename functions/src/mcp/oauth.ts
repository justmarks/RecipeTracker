/**
 * Minimal OAuth 2.1 authorization server for the MCP connector: public
 * clients only, authorization code + PKCE (S256), rotating refresh tokens.
 *
 * The user signs in to the web app with Firebase Auth and approves the
 * connection there; this module turns that approval into codes and tokens.
 * Only SHA-256 hashes of codes and tokens are stored.
 *
 * Collections (no security rule matches them, so clients can't touch them):
 *   oauthCodes/{sha256(code)}    one-time authorization codes
 *   oauthGrants/{grantId}        one per connection; holds the refresh hash
 *   oauthAccess/{sha256(token)}  short-lived access tokens
 */
import {createHash, randomBytes} from "node:crypto";
import {getAuth} from "firebase-admin/auth";
import {getFirestore, Timestamp} from "firebase-admin/firestore";

export const SCOPE = "recipes:read";

const CODE_TTL_MS = 5 * 60 * 1000;
const ACCESS_TTL_SECONDS = 60 * 60;
const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";

/** An error that maps onto an RFC 6749 error response. */
export class OAuthError extends Error {
  /**
   * @param {string} code - RFC 6749 error code.
   * @param {string} message - Human-readable description.
   */
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

/** @return {string} the public origin that Firebase Hosting serves. */
export function publicOrigin(): string {
  return process.env.PUBLIC_ORIGIN || "https://marksrecipebook.web.app";
}

/**
 * The consent page must be served from the Firebase Auth domain
 * (VITE_FIREBASE_AUTH_DOMAIN). On any other host, browsers that partition
 * third-party storage lose the signInWithRedirect result and the user lands
 * back on the sign-in screen.
 *
 * @return {string} the origin that serves /oauth/authorize.
 */
export function consentOrigin(): string {
  return process.env.CONSENT_ORIGIN || process.env.PUBLIC_ORIGIN ||
    "https://marksrecipebook.firebaseapp.com";
}

const sha256 = (value: string, encoding: "hex" | "base64url" = "hex") =>
  createHash("sha256").update(value).digest(encoding);
const randomToken = () => randomBytes(32).toString("base64url");
const after = (ms: number) => Timestamp.fromMillis(Date.now() + ms);
const isExpired = (t: Timestamp) => t.toMillis() <= Date.now();

/**
 * Only Claude's hosted callback and loopback addresses (Claude Code) may
 * receive an authorization code.
 *
 * @param {string} uri - Candidate redirect URI.
 * @return {boolean} whether the URI is allowed.
 */
export function isAllowedRedirect(uri: string): boolean {
  if (uri === CLAUDE_CALLBACK) return true;
  try {
    const url = new URL(uri);
    return url.protocol === "http:" &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
      !url.username && !url.password && !url.hash;
  } catch {
    return false;
  }
}

export type Client = {name: string; redirectUris: string[]};

/**
 * Dynamic Client Registration (RFC 7591). Registration is stateless: the
 * client id encodes the registration, so anonymous callers can't fill the
 * database. It grants no trust — redirect URIs are re-checked on every use.
 *
 * @param {unknown} body - The registration request body.
 * @return {object} the registration response.
 */
export function registerClient(body: unknown) {
  const {client_name: rawName, redirect_uris: uris} =
    (body ?? {}) as {client_name?: unknown; redirect_uris?: unknown};
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 5 ||
      !uris.every((u) => typeof u === "string" && u.length <= 300 && isAllowedRedirect(u))) {
    throw new OAuthError("invalid_redirect_uri", "Only Claude and loopback redirect URIs are accepted.");
  }
  const name = typeof rawName === "string" && rawName.trim() ? rawName.trim().slice(0, 80) : "MCP client";
  const clientId = "c_" + Buffer.from(JSON.stringify({n: name, r: uris})).toString("base64url");
  return {
    client_id: clientId,
    client_name: name,
    redirect_uris: uris as string[],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

/**
 * @param {string} clientId - A client id issued by registerClient.
 * @return {Client} the decoded registration.
 */
export function decodeClient(clientId: string): Client {
  try {
    if (!clientId.startsWith("c_")) throw new Error("prefix");
    const {n, r} = JSON.parse(Buffer.from(clientId.slice(2), "base64url").toString());
    if (typeof n !== "string" || !Array.isArray(r) || !r.every(isAllowedRedirect)) {
      throw new Error("shape");
    }
    return {name: n, redirectUris: r};
  } catch {
    throw new OAuthError("invalid_client", "Unknown client.");
  }
}

/**
 * Loopback clients use an ephemeral port, so the port is ignored for them.
 *
 * @param {string} registered - URI from the registration.
 * @param {string} requested - URI from the authorization request.
 * @return {boolean} whether they match.
 */
export function redirectMatches(registered: string, requested: string): boolean {
  if (registered === requested) return true;
  if (!isAllowedRedirect(registered) || !isAllowedRedirect(requested)) return false;
  const a = new URL(registered);
  const b = new URL(requested);
  if (a.protocol !== "http:") return false;
  a.port = "";
  b.port = "";
  return a.href === b.href;
}

export type AuthorizationRequest = {
  clientId?: string;
  redirectUri?: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  state?: string;
  resource?: string;
};

/**
 * Record the signed-in user's approval and build the redirect back to the
 * client, carrying a one-time code.
 *
 * @param {string} uid - The approving Firebase user.
 * @param {AuthorizationRequest} req - The authorization request parameters.
 * @return {Promise<string>} the URL to send the browser to.
 */
export async function createAuthorizationCode(uid: string, req: AuthorizationRequest): Promise<string> {
  const {clientId = "", redirectUri = "", codeChallenge = "", state, resource} = req;
  const client = decodeClient(clientId);
  if (!client.redirectUris.some((r) => redirectMatches(r, redirectUri))) {
    throw new OAuthError("invalid_request", "redirect_uri is not registered for this client.");
  }
  if (req.codeChallengeMethod !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) {
    throw new OAuthError("invalid_request", "PKCE with S256 is required.");
  }
  checkResource(resource);
  const code = randomToken();
  await getFirestore().collection("oauthCodes").doc(sha256(code)).set({
    uid,
    clientId,
    redirectUri,
    codeChallenge,
    expiresAt: after(CODE_TTL_MS),
  });
  const url = new URL(redirectUri);
  url.searchParams.set("code", code);
  if (state) url.searchParams.set("state", state);
  url.searchParams.set("iss", publicOrigin());
  return url.toString();
}

/** @param {string | undefined} resource - RFC 8707 resource indicator. */
function checkResource(resource: string | undefined): void {
  if (resource && resource.replace(/\/$/, "") !== `${publicOrigin()}/mcp`) {
    throw new OAuthError("invalid_target", "Unknown resource.");
  }
}

/**
 * Disabled or deleted accounts lose access.
 *
 * @param {string} uid - Firebase user id.
 */
async function requireActiveUser(uid: string): Promise<void> {
  const user = await getAuth().getUser(uid).catch((err) => {
    if (err?.code === "auth/user-not-found") return null;
    throw err;
  });
  if (!user || user.disabled) throw new OAuthError("invalid_grant", "Account is not active.");
}

/**
 * @param {string} uid - Token owner.
 * @param {string} grantId - Connection the tokens belong to.
 * @return {object} a new token pair and the hashes to store.
 */
function mintTokens(uid: string, grantId: string) {
  const access = randomToken();
  const refresh = `${grantId}.${randomToken()}`;
  return {
    accessRef: getFirestore().collection("oauthAccess").doc(sha256(access)),
    accessDoc: {uid, grantId, expiresAt: after(ACCESS_TTL_SECONDS * 1000)},
    refreshHash: sha256(refresh),
    response: {
      access_token: access,
      token_type: "Bearer",
      expires_in: ACCESS_TTL_SECONDS,
      refresh_token: refresh,
      scope: SCOPE,
    },
  };
}

/**
 * The token endpoint: authorization_code and refresh_token grants.
 *
 * @param {Record<string, unknown>} body - Form-encoded request body.
 * @return {Promise<object>} the token response.
 */
export async function exchangeToken(body: Record<string, unknown>) {
  const param = (key: string) => typeof body[key] === "string" ? body[key] as string : "";
  checkResource(param("resource") || undefined);
  if (param("grant_type") === "authorization_code") {
    return redeemCode(param("code"), param("client_id"), param("redirect_uri"), param("code_verifier"));
  }
  if (param("grant_type") === "refresh_token") {
    return rotateRefreshToken(param("refresh_token"), param("client_id"));
  }
  throw new OAuthError("unsupported_grant_type", "Unsupported grant_type.");
}

/**
 * @param {string} code - Authorization code.
 * @param {string} clientId - Client redeeming it.
 * @param {string} redirectUri - Must equal the one used to authorize.
 * @param {string} verifier - PKCE code verifier.
 * @return {Promise<object>} the token response.
 */
async function redeemCode(code: string, clientId: string, redirectUri: string, verifier: string) {
  const db = getFirestore();
  const codeRef = db.collection("oauthCodes").doc(sha256(code));
  const invalid = new OAuthError("invalid_grant", "Invalid or expired authorization code.");

  // Consume the code in a transaction so it works exactly once.
  const data = await db.runTransaction(async (tx) => {
    const snap = await tx.get(codeRef);
    if (snap.exists) tx.delete(codeRef);
    return snap.data();
  });
  if (!data || isExpired(data.expiresAt) || data.clientId !== clientId ||
      data.redirectUri !== redirectUri || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
      sha256(verifier, "base64url") !== data.codeChallenge) {
    throw invalid;
  }
  await requireActiveUser(data.uid);

  const grantRef = db.collection("oauthGrants").doc();
  const tokens = mintTokens(data.uid, grantRef.id);
  await db.batch()
    .set(grantRef, {
      uid: data.uid,
      clientId,
      clientName: decodeClient(clientId).name,
      refreshHash: tokens.refreshHash,
      createdAt: Timestamp.now(),
      lastUsedAt: Timestamp.now(),
      expiresAt: after(REFRESH_TTL_MS),
    })
    .set(tokens.accessRef, tokens.accessDoc)
    .commit();
  return tokens.response;
}

/**
 * Rotate the refresh token. Presenting an already-rotated token is treated
 * as theft and ends the whole connection.
 *
 * @param {string} token - `{grantId}.{secret}`.
 * @param {string} clientId - Client presenting it.
 * @return {Promise<object>} the token response.
 */
async function rotateRefreshToken(token: string, clientId: string) {
  const db = getFirestore();
  const invalid = new OAuthError("invalid_grant", "Invalid or expired refresh token.");
  const match = /^([A-Za-z0-9]{1,40})\.[A-Za-z0-9_-]{43}$/.exec(token);
  if (!match) throw invalid;
  const grantRef = db.collection("oauthGrants").doc(match[1]);
  const before = (await grantRef.get()).data();
  if (!before || before.clientId !== clientId) throw invalid;
  await requireActiveUser(before.uid);

  const tokens = mintTokens(before.uid, grantRef.id);
  const rotated = await db.runTransaction(async (tx) => {
    const grant = (await tx.get(grantRef)).data();
    if (!grant) return false;
    if (grant.refreshHash !== sha256(token)) {
      // Only a token this grant really issued counts as reuse, so knowing a
      // grant id isn't enough to disconnect someone.
      if ((grant.usedHashes ?? []).includes(sha256(token))) tx.delete(grantRef);
      return false;
    }
    if (isExpired(grant.expiresAt)) return false;
    tx.update(grantRef, {
      refreshHash: tokens.refreshHash,
      usedHashes: [...(grant.usedHashes ?? []), grant.refreshHash].slice(-20),
      lastUsedAt: Timestamp.now(),
      expiresAt: after(REFRESH_TTL_MS),
    });
    tx.set(tokens.accessRef, tokens.accessDoc);
    return true;
  });
  if (!rotated) throw invalid;
  return tokens.response;
}

/**
 * Resolve a bearer token to its user. The grant must still exist, so
 * disconnecting takes effect immediately.
 *
 * @param {string | undefined} authorization - The Authorization header.
 * @return {Promise<string | null>} the uid, or null if not authorized.
 */
export async function verifyAccessToken(authorization: string | undefined): Promise<string | null> {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? "");
  if (!match) return null;
  const db = getFirestore();
  const data = (await db.collection("oauthAccess").doc(sha256(match[1])).get()).data();
  if (!data || isExpired(data.expiresAt)) return null;
  const grant = await db.collection("oauthGrants").doc(data.grantId).get();
  return grant.exists ? data.uid : null;
}
