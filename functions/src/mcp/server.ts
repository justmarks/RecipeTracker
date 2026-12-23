import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {z} from "zod";
import {getRecipe, listChapters, searchRecipes} from "./recipes";

const annotations = {readOnlyHint: true, openWorldHint: false};
const json = (value: unknown) => ({
  content: [{type: "text" as const, text: JSON.stringify(value)}],
});

/**
 * @param {string} uid - The authenticated user every tool is scoped to.
 * @return {McpServer} a server exposing the read-only recipe tools.
 */
export function buildServer(uid: string): McpServer {
  const server = new McpServer({name: "MarksRecipeBook", version: "1.0.0"});

  server.registerTool("search_recipes", {
    title: "Search recipes",
    description: "Search the user's recipe book, including recipes shared with them. " +
      "Every word in `query` must appear in the title, tags or ingredients. " +
      "Omit all filters to browse everything. Returns summaries; use get_recipe for the full text.",
    inputSchema: {
      query: z.string().max(200).optional().describe("Words to match, e.g. \"chicken lemon\""),
      chapter: z.string().max(100).optional().describe("Chapter name from list_chapters"),
      tag: z.string().max(100).optional(),
      favoritesOnly: z.boolean().optional(),
      limit: z.number().int().min(1).max(200).optional().describe("Default 50"),
      offset: z.number().int().min(0).optional(),
    },
    annotations,
  }, async (args) => json(await searchRecipes(uid, args)));

  server.registerTool("get_recipe", {
    title: "Get a recipe",
    description: "Full ingredients, instructions and notes for one recipe.",
    inputSchema: {id: z.string().max(128).describe("Recipe id from search_recipes")},
    annotations,
  }, async ({id}) => {
    const recipe = await getRecipe(uid, id);
    return recipe ? json(recipe) : {...json({error: "Recipe not found."}), isError: true};
  });

  server.registerTool("list_chapters", {
    title: "List chapters",
    description: "The recipe book's chapters in order, with recipe counts.",
    inputSchema: {},
    annotations,
  }, async () => json(await listChapters(uid)));

  return server;
}
