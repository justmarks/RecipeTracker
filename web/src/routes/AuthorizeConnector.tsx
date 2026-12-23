import { useState } from "react";
import { useSearchParams } from "react-router";
import { httpsCallable } from "firebase/functions";
import { functions } from "../lib/firebase";
import { useAuth } from "../lib/useAuth";

const approve = httpsCallable<Record<string, string>, { redirectUrl: string }>(
  functions,
  "approveConnector",
);

/**
 * OAuth consent page for the MCP connector. The server validates every
 * parameter before issuing a code; this page only asks the user.
 */
export function AuthorizeConnector() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const get = (key: string) => params.get(key) ?? "";
  const redirectUri = get("redirect_uri");
  const host = URL.canParse(redirectUri) ? new URL(redirectUri).host : "";
  // Never let another site frame the Allow button.
  const framed = window.top !== window.self;

  async function allow() {
    setBusy(true);
    setError(null);
    try {
      const { data } = await approve({
        clientId: get("client_id"),
        redirectUri,
        codeChallenge: get("code_challenge"),
        codeChallengeMethod: get("code_challenge_method"),
        state: get("state"),
        resource: get("resource"),
      });
      window.location.assign(data.redirectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't connect.");
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-paper-100 px-6">
      <main className="w-full max-w-[420px] rounded-lg bg-white border border-[var(--border-faint)] shadow-sm px-6 py-6">
        <h1 className="font-display text-2xl font-medium text-ink-900 m-0 mb-3">
          Connect to your recipes?
        </h1>
        {framed || !host || get("response_type") !== "code" ? (
          <p className="text-sm text-ink-500">
            This connection request isn't valid. Start again from Claude.
          </p>
        ) : (
          <>
            <p className="text-sm text-ink-900">
              An app at <strong>{host}</strong> is asking to read your recipes,
              including ones shared with you, and your chapters, favorites and
              notes. It can't change anything.
            </p>
            <p className="text-sm text-ink-500">
              Signed in as {user?.email}. Only allow this if you just started
              connecting from Claude.
            </p>
            {error && (
              <p role="alert" className="text-sm text-tomato-700">
                {error}
              </p>
            )}
            <div className="mt-5 flex gap-3 justify-end">
              <a href="/" className="px-4 py-2 text-sm text-ink-500 no-underline">
                Cancel
              </a>
              <button
                type="button"
                onClick={() => void allow()}
                disabled={busy}
                className="rounded-md bg-tomato-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              >
                {busy ? "Connecting…" : "Allow"}
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
