// Fails if the version differs between app.json, package.json and constants/appInfo.ts
// (and the git tag, when given as argv[2], e.g. "v1.1.3").
const fs = require("fs");
const app = JSON.parse(fs.readFileSync("app.json", "utf8")).expo.version;
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8")).version;
const info = fs.readFileSync("constants/appInfo.ts", "utf8").match(/APP_VERSION = "([^"]+)"/)?.[1];
const tag = process.argv[2]?.replace(/^v/, "").replace(/-native$/, "");
const versions = { "app.json": app, "package.json": pkg, "appInfo.ts": info, ...(tag ? { tag } : {}) };
if (new Set(Object.values(versions)).size !== 1) {
  console.error("Version mismatch:", versions);
  process.exit(1);
}
console.log("Version OK:", app);
