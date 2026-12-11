// Copies the browser libraries the app ships with from node_modules into
// static/vendor, so the app never needs a CDN at run time.
import { cpSync, mkdirSync } from "node:fs";

const copies = [
  ["node_modules/matter-js/build/matter.min.js", "static/vendor/matter.min.js"],
  ["node_modules/@fortawesome/fontawesome-free/css/all.min.css", "static/vendor/fontawesome/css/all.min.css"],
  ["node_modules/@fortawesome/fontawesome-free/webfonts", "static/vendor/fontawesome/webfonts"],
];
for (const [from, to] of copies) {
  mkdirSync(to.substring(0, to.lastIndexOf("/")), { recursive: true });
  cpSync(from, to, { recursive: true });
  console.log("copied", to);
}
