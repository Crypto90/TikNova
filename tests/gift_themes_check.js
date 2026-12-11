// Prints which alert theme each gift name gets, using the overlay's own table.
// Usage: node tests/gift_themes_check.js "Rose" "Lion" ...
const fs = require("fs");
const src = fs.readFileSync(__dirname + "/../templates/overlays/alerts.html", "utf8");
const table = src.slice(src.indexOf("const GIFT_WORDS = ["), src.indexOf("function hashOf"));
const GIFT_WORDS = new Function(table + "; return GIFT_WORDS;")();
const out = {};
process.argv.slice(2).forEach(function (name) {
  const hit = GIFT_WORDS.find(function (entry) { return entry[1].test(name.toLowerCase()); });
  out[name] = hit ? hit[0] : "showcase";
});
console.log(JSON.stringify(out));
