// Finds names used before their own `const`, `let` or `class` line has run: "Cannot access 'free' before initialization".
// That is what froze Station Shine in 2.2.6: a drawing loop called the helper free(), and further down the same function
// a `const free` for the camera had been added. The name belongs to its whole block from the first line on.
//
//   node --expose-internals tests/scopes_check.mjs static/js/play3d.js static/js/games/home.js …
//   node --expose-internals tests/scopes_check.mjs --page page.html          (the scripts inside a page as the browser gets it)
//
// It follows real scopes, so `const a = 1, free = 2` and helpers written as `const free = function` are seen as well.
// EARLY: used above its declaration in the same run of the code: throws whenever that line is reached.
// HIDES: a value with the name of a function outside of it, used above its declaration by a function inside the block: throws if that one is called too soon.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const acorn = createRequire(import.meta.url)("internal/deps/acorn/acorn/dist/acorn");

const isFunction = (n) => n.type === "FunctionDeclaration" || n.type === "FunctionExpression" || n.type === "ArrowFunctionExpression";
const names = (p, out) => {
  if (!p) return out;
  if (p.type === "Identifier") out.push(p);
  else if (p.type === "ObjectPattern") p.properties.forEach((q) => names(q.type === "RestElement" ? q.argument : q.value, out));
  else if (p.type === "ArrayPattern") p.elements.forEach((q) => names(q, out));
  else if (p.type === "AssignmentPattern") names(p.left, out);
  else if (p.type === "RestElement") names(p.argument, out);
  return out;
};

export function check(source, file, module) {
  const tree = acorn.parse(source, { ecmaVersion: "latest", sourceType: module ? "module" : "script", locations: true, allowReturnOutsideFunction: true, allowHashBang: true });
  const found = [];
  const scope = (up, fn) => ({ up, fn, own: new Map() });
  const declare = (s, id, kind, from, holds) => { if (!s.own.has(id.name)) s.own.set(id.name, { kind, from, holds, line: id.loc.start.line }); };
  const holdsFunction = (init) => !!init && isFunction(init);
  // what a block declares counts from its first line on, so it is collected before anything in it is read
  const collect = (list, s) => list.forEach((n) => {
    const d = n.type === "ExportNamedDeclaration" || n.type === "ExportDefaultDeclaration" ? n.declaration : n;
    if (!d) return;
    if (d.type === "VariableDeclaration" && d.kind !== "var") d.declarations.forEach((v) => names(v.id, []).forEach((id) => declare(s, id, "late", v.end, holdsFunction(v.init))));
    else if (d.type === "ClassDeclaration" && d.id) declare(s, d.id, "late", d.end, true);
    else if (d.type === "FunctionDeclaration" && d.id) declare(s, d.id, "at once", 0, true);
    else if (d.type === "ImportDeclaration") d.specifiers.forEach((v) => declare(s, v.local, "at once", 0, false));
  });
  const vars = (n, s) => {
    if (!n || typeof n.type !== "string") return;
    if (n.type === "VariableDeclaration" && n.kind === "var") n.declarations.forEach((v) => names(v.id, []).forEach((id) => declare(s, id, "at once", 0, holdsFunction(v.init))));
    for (const k in n) { if (k === "loc") continue; const v = n[k]; (Array.isArray(v) ? v : [v]).forEach((c) => { if (c && typeof c.type === "string" && !isFunction(c)) vars(c, s); }); }
  };
  const use = (id, s, fn) => {
    for (let at = s; at; at = at.up) {
      const d = at.own.get(id.name); if (!d) continue;
      if (d.kind !== "late" || id.start >= d.from) return;
      const say = (what) => found.push({ what, file, line: id.loc.start.line, name: id.name, declared: d.line });
      if (at.fn === fn) return say("EARLY");
      for (let out = at.up; out; out = out.up) { const o = out.own.get(id.name); if (o) { if (o.holds) say("HIDES"); return; } }
      return;
    }
  };
  const walk = (n, s, fn) => {
    if (!n || typeof n.type !== "string") return;
    if (isFunction(n)) {
      const inner = scope(s, n);
      if (n.type === "FunctionExpression" && n.id) declare(inner, n.id, "at once", 0, true);
      n.params.forEach((p) => names(p, []).forEach((id) => declare(inner, id, "at once", 0, false)));
      n.params.forEach((p) => patterns(p, inner, n));
      vars(n.body, inner);
      if (n.body.type === "BlockStatement") { collect(n.body.body, inner); n.body.body.forEach((c) => walk(c, inner, n)); } else walk(n.body, inner, n);
      return;
    }
    if (n.type === "BlockStatement" || n.type === "StaticBlock") { const inner = scope(s, fn); collect(n.body, inner); n.body.forEach((c) => walk(c, inner, fn)); return; }
    if (n.type === "SwitchStatement") { walk(n.discriminant, s, fn); const inner = scope(s, fn); n.cases.forEach((c) => collect(c.consequent, inner)); n.cases.forEach((c) => { walk(c.test, inner, fn); c.consequent.forEach((q) => walk(q, inner, fn)); }); return; }
    if (n.type === "ForStatement") { const inner = scope(s, fn); if (n.init) collect([n.init], inner); [n.init, n.test, n.update, n.body].forEach((c) => walk(c, inner, fn)); return; }
    if (n.type === "ForInStatement" || n.type === "ForOfStatement") { const inner = scope(s, fn); if (n.left.type === "VariableDeclaration" && n.left.kind !== "var") n.left.declarations.forEach((v) => names(v.id, []).forEach((id) => declare(inner, id, "late", n.right.end, false))); walk(n.right, inner, fn); if (n.left.type !== "VariableDeclaration") walk(n.left, inner, fn); walk(n.body, inner, fn); return; }
    if (n.type === "CatchClause") { const inner = scope(s, fn); names(n.param, []).forEach((id) => declare(inner, id, "at once", 0, false)); walk(n.body, inner, fn); return; }
    if (n.type === "VariableDeclarator") { patterns(n.id, s, fn); walk(n.init, s, fn); return; }
    if (n.type === "ClassDeclaration" || n.type === "ClassExpression") {                 // methods run later, like any function; what the class extends and its static values run at once
      const inner = scope(s, fn); if (n.id) declare(inner, n.id, "at once", 0, true); walk(n.superClass, s, fn);
      n.body.body.forEach((m) => { if (m.type === "StaticBlock") { walk(m, inner, fn); return; } if (m.computed) walk(m.key, inner, fn); if (m.type === "PropertyDefinition" && !m.static) walk(m.value, scope(inner, m), m); else walk(m.value, inner, fn); }); return;
    }
    if (n.type === "Identifier") { use(n, s, fn); return; }
    if (n.type === "MemberExpression") { walk(n.object, s, fn); if (n.computed) walk(n.property, s, fn); return; }
    if (n.type === "Property") { if (n.computed) walk(n.key, s, fn); walk(n.value, s, fn); return; }
    if (n.type === "LabeledStatement") { walk(n.body, s, fn); return; }
    if (n.type === "BreakStatement" || n.type === "ContinueStatement" || n.type === "ImportDeclaration" || n.type === "MetaProperty") return;
    if (n.type === "ExportNamedDeclaration") { walk(n.declaration, s, fn); return; }
    for (const k in n) { if (k === "loc" || k === "type") continue; const v = n[k]; if (Array.isArray(v)) v.forEach((c) => walk(c, s, fn)); else if (v && typeof v.type === "string") walk(v, s, fn); }
  };
  const patterns = (p, s, fn) => {                                                       // only what is worked out in a pattern: its default values and [keys]
    if (!p) return;
    if (p.type === "AssignmentPattern") { patterns(p.left, s, fn); walk(p.right, s, fn); }
    else if (p.type === "ObjectPattern") p.properties.forEach((q) => { if (q.computed) walk(q.key, s, fn); patterns(q.type === "RestElement" ? q.argument : q.value, s, fn); });
    else if (p.type === "ArrayPattern") p.elements.forEach((q) => patterns(q, s, fn));
    else if (p.type === "RestElement") patterns(p.argument, s, fn);
  };
  const top = scope(null, tree); vars(tree, top); collect(tree.body, top); tree.body.forEach((n) => walk(n, top, tree));
  return found;
}

/** For scripts/home_levels.py: which HOME.something the entries of a file's tables use: { idol: ["idol", "clay"], … }. A table is an object written straight into
    the file; what the file's own functions use, tables or not, stands under "": that is needed whichever entry is played. */
function entries(source, out) {
  const tree = acorn.parse(source, { ecmaVersion: "latest" });
  const each = (n, take) => { if (!n || typeof n.type !== "string" || take(n) === false) return; for (const k in n) { const v = n[k]; (Array.isArray(v) ? v : [v]).forEach((c) => { if (c && typeof c.type === "string") each(c, take); }); } };
  const used = (n) => { const names = new Set(); each(n, (m) => { if (m.type === "MemberExpression" && m.object.name === "HOME" && !m.computed) names.add(m.property.name); }); return names; };
  const add = (key, names) => { if (names.size) out[key] = [...new Set([...(out[key] || []), ...names])]; };
  const walk = (n) => {
    if (n.type === "ObjectExpression") { n.properties.forEach((p) => { if (p.type === "Property" && !p.computed) add(p.key.name || String(p.key.value), used(p.value)); }); return false; }
    if (n.type === "AssignmentExpression" && n.left.type === "MemberExpression") { each(n.right, walk); return false; }                      // what gets a name here is not used here
    if (/Function/.test(n.type) && !whole.has(n)) { add("", used(n)); return false; }
    if (n.type === "MemberExpression" && n.object.name === "HOME" && !n.computed) add("", new Set([n.property.name]));
    return true;
  };
  const whole = new Set(tree.body.map((s) => s.expression && s.expression.type === "CallExpression" && s.expression.callee));             // the function around the whole file
  each(tree, walk);
  return out;
}

/** For scripts/home_levels.py: a file of VacuumAdventure in two: the place that is built in it (HOME.PLACES.x = …), and the rest, its building blocks. */
function parted(source) {
  const places = {}, cuts = [];
  const each = (n) => { if (!n || typeof n.type !== "string") return; if (n.type === "ExpressionStatement" && n.expression.type === "AssignmentExpression") { const l = n.expression.left; if (l.type === "MemberExpression" && !l.computed && l.object.type === "MemberExpression" && l.object.property.name === "PLACES") { places[l.property.name] = source.slice(n.start, n.end); cuts.push([n.start, n.end]); } return; } for (const k in n) { const v = n[k]; (Array.isArray(v) ? v : [v]).forEach((c) => { if (c && typeof c.type === "string") each(c); }); } };
  each(acorn.parse(source, { ecmaVersion: "latest" }));
  let kit = source; cuts.sort((a, b) => b[0] - a[0]).forEach(([from, to]) => { kit = kit.slice(0, from) + kit.slice(to); });
  return { places, kit };
}

const args = process.argv.slice(2), page = args[0] === "--page", told = args[0] === "--parted" || args[0] === "--entries";
const tell = (what) => process.stdout.write(JSON.stringify(what) + "\n");       // long: the process ends by itself once it is written
if (args[0] === "--parted") { tell(Object.fromEntries(args.slice(1).map((file) => [file, parted(readFileSync(file, "utf8"))]))); }
if (args[0] === "--entries") { const out = {}; args.slice(1).forEach((file) => entries(readFileSync(file, "utf8"), out)); tell(out); }
let bad = 0, read = 0;
(told ? [] : page ? args.slice(1) : args).forEach((file) => {
  const text = readFileSync(file, "utf8"), parts = [];
  if (page) { const tag = /<script([^>]*)>([\s\S]*?)<\/script>/gi; for (let m; (m = tag.exec(text));) if (!/\bsrc=/.test(m[1]) && !/type=["'](?!module|text\/javascript)/.test(m[1]) && m[2].trim()) parts.push([m[2], /type=["']module/.test(m[1]), text.slice(0, m.index).split("\n").length - 1]); }
  else parts.push([text, /^\s*(import|export)\b/m.test(text), 0]);
  parts.forEach(([source, module, from]) => {
    read++;
    let list; try { list = check(source, file, module); } catch (e) { console.log(`UNREADABLE ${file}:${from + 1}: ${e.message}`); bad++; return; }
    list.forEach((f) => { bad++; console.log(`${f.what} ${f.file}:${f.line + from}: ${f.name} is used here, and declared in line ${f.declared + from}`); });
  });
});
if (!told) console.log(`${read} scripts read, ${bad} found`);
process.exitCode = bad ? 1 : 0;
