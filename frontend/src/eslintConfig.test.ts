import { ESLint } from "eslint";
import { expect, it } from "vitest";

it("reports raw colours in the app's sources", async () => {
  const config = await new ESLint({ cwd: process.cwd() }).calculateConfigForFile("src/App.tsx");
  expect(config?.rules?.["@rudehn/no-raw-colors"]).toEqual([2]);
});
