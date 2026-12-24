import {beforeEach, describe, expect, it, vi} from "vitest";

const docs = new Map<string, Record<string, unknown>>();
vi.mock("firebase-admin/firestore", () => ({
  Timestamp: {},
  getFirestore: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => ({
          exists: docs.has(`${name}/${id}`),
          data: () => docs.get(`${name}/${id}`),
          get: (field: string) => docs.get(`${name}/${id}`)?.[field],
        }),
      }),
    }),
  }),
}));

import {consentOrigin, decodeClient, isAllowedRedirect, redirectMatches, registerClient} from "../mcp/oauth";
import {getRecipe} from "../mcp/recipes";

const CLAUDE = "https://claude.ai/api/mcp/auth_callback";

describe("redirect URIs", () => {
  it("accepts only Claude's callback and loopback", () => {
    expect(isAllowedRedirect(CLAUDE)).toBe(true);
    expect(isAllowedRedirect("http://localhost:3118/callback")).toBe(true);
    for (const bad of [
      "https://evil.example/cb",
      "https://claude.ai/api/mcp/auth_callback/x",
      "http://localhost.evil.example/callback",
      "http://localhost@evil.example/callback",
      "javascript:alert(1)",
    ]) {
      expect(isAllowedRedirect(bad), bad).toBe(false);
    }
  });

  it("ignores the port for loopback only", () => {
    expect(redirectMatches("http://localhost/callback", "http://localhost:5000/callback")).toBe(true);
    expect(redirectMatches("http://localhost/callback", "http://127.0.0.1/callback")).toBe(false);
    expect(redirectMatches(CLAUDE, "https://claude.ai:8443/api/mcp/auth_callback")).toBe(false);
  });

  it("re-checks them when decoding a client id", () => {
    const {client_id: id} = registerClient({client_name: "Claude", redirect_uris: [CLAUDE]});
    expect(decodeClient(id)).toEqual({name: "Claude", redirectUris: [CLAUDE]});
    const forged = "c_" + Buffer.from(JSON.stringify({n: "x", r: ["https://evil.example"]}))
      .toString("base64url");
    expect(() => decodeClient(forged)).toThrow("Unknown client.");
    expect(() => registerClient({redirect_uris: ["https://evil.example"]})).toThrow();
  });
});

describe("consent page", () => {
  it("is served from the Firebase Auth domain by default", () => {
    expect(consentOrigin()).toBe("https://marksrecipebook.firebaseapp.com");
  });
});

describe("getRecipe access", () => {
  beforeEach(() => {
    docs.clear();
    docs.set("recipes/r1", {ownerId: "owner", title: "Soup", category: "soup", sharedWith: ["friend"]});
  });

  it("allows the owner, explicit shares and auto-shares", async () => {
    expect(await getRecipe("owner", "r1")).toMatchObject({title: "Soup"});
    expect(await getRecipe("friend", "r1")).not.toBeNull();
    expect(await getRecipe("family", "r1")).toBeNull();
    docs.set("autoShares/owner_family", {});
    expect(await getRecipe("family", "r1")).not.toBeNull();
  });

  it("never returns owner or sharing fields", async () => {
    const recipe = await getRecipe("friend", "r1");
    expect(recipe).not.toHaveProperty("ownerId");
    expect(recipe).not.toHaveProperty("sharedWith");
  });
});
