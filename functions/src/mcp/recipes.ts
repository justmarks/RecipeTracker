/**
 * Read-only recipe access for the MCP tools.
 *
 * The Admin SDK bypasses firestore.rules, so this file enforces the same
 * read predicate itself: owner, listed in sharedWith, or holding an
 * autoShares grant from the owner. Keep it in step with firestore.rules.
 * Nothing here writes to Firestore.
 */
import {getFirestore} from "firebase-admin/firestore";
import type {DocumentData} from "firebase-admin/firestore";

/**
 * @param {string} uid - Reader.
 * @return {Promise<Map<string, DocumentData>>} every recipe they can read.
 */
async function visibleRecipes(uid: string): Promise<Map<string, DocumentData>> {
  const db = getFirestore();
  const recipes = db.collection("recipes");
  const grants = await db.collection("autoShares").where("granteeUid", "==", uid).get();
  const owners = new Set<string>([uid, ...grants.docs.map((d) => d.get("ownerId") as string)]);
  const snaps = await Promise.all([
    ...[...owners].map((owner) => recipes.where("ownerId", "==", owner).get()),
    recipes.where("sharedWith", "array-contains", uid).get(),
  ]);
  return new Map(snaps.flatMap((s) => s.docs.map((d) => [d.id, d.data()] as const)));
}

/**
 * @param {string} uid - Reader.
 * @return {Promise<Set<string>>} ids of the recipes they favorited.
 */
async function favoriteIds(uid: string): Promise<Set<string>> {
  const snap = await getFirestore().collection("favorites").where("uid", "==", uid).get();
  return new Set(snap.docs.map((d) => d.get("recipeId") as string));
}

/**
 * @param {unknown} sections - A Section<string>[] as stored.
 * @return {string[]} headings and items as one flat list.
 */
function flatten(sections: unknown): string[] {
  if (!Array.isArray(sections)) return [];
  return sections.flatMap((s) => [s?.heading, ...(Array.isArray(s?.items) ? s.items : [])])
    .filter((x): x is string => typeof x === "string");
}

export type SearchArgs = {
  query?: string;
  chapter?: string;
  tag?: string;
  favoritesOnly?: boolean;
  limit?: number;
  offset?: number;
};

/**
 * Search in memory: a personal collection is small, and this gives substring
 * matching and AND semantics that array-contains-any can't.
 *
 * @param {string} uid - Reader.
 * @param {SearchArgs} args - Filters and paging.
 * @return {Promise<object>} matching summaries, sorted by title.
 */
export async function searchRecipes(uid: string, args: SearchArgs) {
  const {query = "", chapter, tag, favoritesOnly, limit = 50, offset = 0} = args;
  const [all, favorites] = await Promise.all([visibleRecipes(uid), favoriteIds(uid)]);
  const words = query.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const matches = [...all]
    .filter(([id, r]) => {
      const tags: string[] = r.tags ?? [];
      if (chapter && String(r.category).toLowerCase() !== chapter.toLowerCase()) return false;
      if (tag && !tags.includes(tag.toLowerCase())) return false;
      if (favoritesOnly && !favorites.has(id)) return false;
      if (words.length === 0) return true;
      const text = [r.title, ...tags, ...flatten(r.ingredients)].join("\n").toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .sort(([, a], [, b]) => String(a.title).localeCompare(String(b.title)));
  return {
    total: matches.length,
    offset,
    recipes: matches.slice(offset, offset + limit).map(([id, r]) => ({
      id,
      title: r.title,
      chapter: r.category,
      tags: r.tags ?? [],
      totalTime: r.totalTime,
      rating: r.rating,
      lastMadeDate: r.lastMadeDate,
      favorite: favorites.has(id),
    })),
  };
}

/**
 * @param {string} uid - Reader.
 * @param {string} id - Recipe id.
 * @return {Promise<object | null>} the recipe, or null if it doesn't exist
 *   or the user can't read it (indistinguishable on purpose).
 */
export async function getRecipe(uid: string, id: string) {
  if (!id || id.includes("/")) return null;
  const db = getFirestore();
  const r = (await db.collection("recipes").doc(id).get()).data();
  if (!r) return null;
  const readable = r.ownerId === uid ||
    (Array.isArray(r.sharedWith) && r.sharedWith.includes(uid)) ||
    (await db.collection("autoShares").doc(`${r.ownerId}_${uid}`).get()).exists;
  if (!readable) return null;
  const [note, favorite] = await Promise.all([
    db.collection("userRecipeNotes").doc(`${uid}_${id}`).get(),
    db.collection("favorites").doc(`${uid}_${id}`).get(),
  ]);
  // Explicit field list: never return ownerId or other users' emails.
  return {
    id,
    title: r.title,
    chapter: r.category,
    tags: r.tags ?? [],
    source: r.source,
    yield: r.yield,
    prepTime: r.prepTime,
    cookTime: r.cookTime,
    totalTime: r.totalTime,
    rating: r.rating,
    lastMadeDate: r.lastMadeDate,
    ingredients: r.ingredients,
    instructions: r.instructions,
    notes: r.notes,
    myNotes: note.get("notes") as string | undefined,
    favorite: favorite.exists,
  };
}

/**
 * @param {string} uid - Reader.
 * @return {Promise<object>} chapters in the user's order, with recipe counts.
 */
export async function listChapters(uid: string) {
  const [user, all] = await Promise.all([
    getFirestore().collection("users").doc(uid).get(),
    visibleRecipes(uid),
  ]);
  const counts = new Map<string, number>();
  for (const name of (user.get("categories") as string[] | undefined) ?? []) counts.set(name, 0);
  for (const r of all.values()) counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
  return {chapters: [...counts].map(([name, recipes]) => ({name, recipes}))};
}
