/** Callables the web app uses to approve, list and revoke connections. */
import {HttpsError, onCall} from "firebase-functions/https";
import {getApps, initializeApp} from "firebase-admin/app";
import {getFirestore, Timestamp} from "firebase-admin/firestore";
import {createAuthorizationCode, decodeClient, OAuthError} from "./oauth";
import type {AuthorizationRequest} from "./oauth";

if (getApps().length === 0) initializeApp();

/**
 * @param {string | undefined} uid - Caller's uid, if signed in.
 * @return {string} the uid.
 */
function requireUid(uid: string | undefined): string {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in to manage connections.");
  return uid;
}

export const approveConnector = onCall<AuthorizationRequest>(async (request) => {
  const uid = requireUid(request.auth?.uid);
  try {
    const data = request.data ?? {};
    const redirectUrl = await createAuthorizationCode(uid, data);
    return {redirectUrl, clientName: decodeClient(data.clientId ?? "").name};
  } catch (err) {
    if (err instanceof OAuthError) throw new HttpsError("invalid-argument", err.message);
    throw err;
  }
});

export const listConnectors = onCall(async (request) => {
  const uid = requireUid(request.auth?.uid);
  const snap = await getFirestore().collection("oauthGrants").where("uid", "==", uid).get();
  return {
    connectors: snap.docs
      .filter((d) => (d.get("expiresAt") as Timestamp).toMillis() > Date.now())
      .map((d) => ({
        id: d.id,
        name: d.get("clientName") as string,
        lastUsedAt: (d.get("lastUsedAt") as Timestamp).toMillis(),
      })),
  };
});

export const revokeConnector = onCall<{id?: string}>(async (request) => {
  const uid = requireUid(request.auth?.uid);
  const id = request.data?.id;
  if (!id || id.includes("/")) throw new HttpsError("invalid-argument", "id is required.");
  const ref = getFirestore().collection("oauthGrants").doc(id);
  if ((await ref.get()).get("uid") !== uid) {
    throw new HttpsError("not-found", "Connection not found.");
  }
  await ref.delete();
  return {ok: true};
});
