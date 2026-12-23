import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../lib/firebase";

type Connector = { id: string; name: string; lastUsedAt: number };

const list = httpsCallable<void, { connectors: Connector[] }>(functions, "listConnectors");
const revoke = httpsCallable<{ id: string }, { ok: boolean }>(functions, "revokeConnector");

/** Apps connected through MCP, with a way to disconnect each one. */
export function ConnectedApps() {
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    list()
      .then(({ data }) => setConnectors(data.connectors))
      .catch(() => setError("Couldn't load connected apps."));
  }, []);

  async function disconnect(id: string) {
    setError(null);
    try {
      await revoke({ id });
      setConnectors((current) => current.filter((c) => c.id !== id));
    } catch {
      setError("Couldn't disconnect. Try again.");
    }
  }

  // Stay out of the way until something is connected.
  if (connectors.length === 0 && !error) return null;

  return (
    <div className="mb-6">
      <div className="font-sans text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500 px-1 mb-2">
        Connected apps
      </div>
      {error && (
        <p role="alert" className="text-sm text-tomato-700 px-1">
          {error}
        </p>
      )}
      <ul className="list-none m-0 p-0 bg-white rounded-lg border border-[var(--border-faint)] divide-y divide-[var(--border-faint)]">
        {connectors.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-3 min-h-[52px]">
            <span className="flex-1 min-w-0">
              <span className="block text-md text-ink-900 truncate">{c.name}</span>
              <span className="block text-sm text-ink-500">
                Last signed in {new Date(c.lastUsedAt).toLocaleDateString()}
              </span>
            </span>
            <button
              type="button"
              onClick={() => void disconnect(c.id)}
              className="text-sm font-semibold text-tomato-700"
            >
              Disconnect
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
