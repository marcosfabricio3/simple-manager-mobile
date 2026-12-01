const { spawnSync } = require("child_process");
const fs = require("fs");

const run = (tag) =>
  spawnSync("node", ["scripts/check-version.js", ...(tag ? [tag] : [])], { encoding: "utf8" });
const current = JSON.parse(fs.readFileSync("package.json", "utf8")).version;

describe("scripts/check-version.js", () => {
  it("passes with no tag when the version files agree", () => {
    expect(run().status).toBe(0);
  });
  it("passes when the tag matches, with or without -native", () => {
    expect(run(`v${current}`).status).toBe(0);
    expect(run(`v${current}-native`).status).toBe(0);
  });
  it("fails when the tag differs", () => {
    expect(run("v0.0.1").status).toBe(1);
  });
});
