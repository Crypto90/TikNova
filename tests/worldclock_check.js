/* The arithmetic of the World Clock, run by tests/test_worldclock.py: node tests/worldclock_check.js */
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const clock = require(path.join(__dirname, "..", "static", "js", "worldclock.js"));
const utc = function (text) { return Date.parse(text + "Z"); }, HOUR = 3600000;
const place = function (zone, country, main) { return { zone: zone, country: country, main: Boolean(main) }; };
const BERLIN = place("Europe/Berlin", "DE"), TOKYO = place("Asia/Tokyo", "JP"), INDIA = place("Asia/Kolkata", "IN"), SAO_PAULO = place("America/Sao_Paulo", "BR"), RIYADH = place("Asia/Riyadh", "SA");

// Every zone in the list exists, and every country is there once.
clock.PLACES.forEach(function (entry) { assert.match(entry.country, /^[A-Z]{2}$/); entry.zones.forEach(function (zone) { assert.ok(clock.at(0, zone), zone); }); });
assert.equal(new Set(clock.PLACES.map(function (entry) { return entry.country; })).size, clock.PLACES.length);
assert.ok(clock.PLACES.length > 200);
assert.equal(clock.at(0, "Mars/Olympus"), null);

// An older browser knows some zones by their old name only: they have their time all the same, in the names and lists of the page as well.
{
  const all = Intl.DateTimeFormat, file = require.resolve(path.join(__dirname, "..", "static", "js", "worldclock.js"));
  Intl.DateTimeFormat = function (language, options) { if (options && /Kyiv|Nuuk/.test(options.timeZone)) throw new RangeError(options.timeZone); return new all(language, options); };
  delete require.cache[file];
  const old = require(file), words = old.words("en", "Europe/Berlin"), KYIV = place("Europe/Kyiv", "UA"), when = utc("2026-01-15T18:00");
  assert.equal(old.at(when, "Europe/Kyiv").hour, 20);
  assert.match(words.time(when, "Europe/Kyiv"), /8|20/);
  assert.match(words.there([KYIV, BERLIN], when, when + HOUR)[0], /Ukraine/);
  assert.ok(words.primeTime(KYIV, when) && words.time(when, "America/Nuuk"));
  Intl.DateTimeFormat = all;
}

// Winter and summer time, zones off by half an hour, and the day over there.
assert.deepEqual(clock.at(utc("2026-01-15T18:00"), "Europe/Berlin"), { hour: 19, minute: 0, weekday: 3, day: 20468 });
assert.equal(clock.at(utc("2026-07-15T18:00"), "Europe/Berlin").hour, 20);
assert.deepEqual([clock.at(utc("2026-01-15T18:00"), "Asia/Kolkata").hour, clock.at(utc("2026-01-15T18:00"), "Asia/Kolkata").minute], [23, 30]);
assert.equal(clock.at(utc("2026-01-15T18:00"), "Asia/Tokyo").day, 20469);

// Evenings are good, nights are not, free days start earlier, and the weekend is not everywhere on the same days.
assert.ok(clock.good(utc("2026-01-14T19:30"), BERLIN) > 0.9 && clock.good(utc("2026-01-15T02:30"), BERLIN) < 0.1);
assert.ok(clock.good(utc("2026-01-17T14:00"), BERLIN) > clock.good(utc("2026-01-14T14:00"), BERLIN) + 0.2, "Saturday afternoon beats Wednesday afternoon");
assert.ok(clock.good(utc("2026-01-16T11:00"), RIYADH) > clock.good(utc("2026-01-16T11:00"), place("Africa/Nairobi", "KE")) + 0.2, "Friday is free in Saudi Arabia");
assert.equal(clock.doing(utc("2026-01-15T02:00"), BERLIN), "asleep");
assert.equal(clock.doing(utc("2026-01-15T19:00"), BERLIN), "prime time");

// A week is seven days of hours from today's midnight, and the hours of one audience are its evening.
const now = utc("2026-01-14T11:20"), week = clock.week(now, "Europe/Berlin", [BERLIN], []);
assert.equal(week.length, 168);
assert.deepEqual([week[0].hour, week[0].day, week[167].day], [0, 0, 6]);
const evening = clock.best(week.slice(0, 24), now);
assert.deepEqual([clock.at(evening.from, "Europe/Berlin").hour, clock.at(evening.to, "Europe/Berlin").hour], [19, 23]);

// What is left of today. Nobody is sent live for the last minutes of the evening, and an evening further west goes on after midnight.
const LONDON = "Europe/London", NEW_YORK = place("America/New_York", "US");
const left = function (home, places, when) { const found = clock.tonight(clock.week(utc(when), home, places, []), utc(when)); return found && [clock.at(found.from, home).hour, clock.at(found.to, home).hour]; };
assert.deepEqual(left("Europe/Berlin", [BERLIN], "2026-01-14T11:20"), [19, 23]);
assert.deepEqual(left("Europe/Berlin", [BERLIN], "2026-01-14T19:20"), [20, 23]);
[ "2026-01-14T21:58", "2026-01-14T22:58"].forEach(function (when) { assert.equal(left("Europe/Berlin", [BERLIN], when), null, when); });
assert.deepEqual(left(LONDON, [NEW_YORK], "2026-01-14T20:00"), [0, 4]);
const brazil = clock.week(utc("2026-01-14T11:20"), "Europe/Berlin", [SAO_PAULO], []);
[0, 1, 2].forEach(function (day) { const found = clock.bestOf(brazil, day, 0); assert.equal(clock.at(found.from, "Europe/Berlin").day - clock.at(brazil[0].at, "Europe/Berlin").day, day); assert.ok(found.to - found.from >= 3 * HOUR, "it goes on after midnight"); });

// Two audiences: the best hours are good for both. A star moves them towards the more important one.
const both = clock.week(now, "Europe/Berlin", [BERLIN, SAO_PAULO], []), found = clock.best(both, now);
assert.ok(clock.good(found.from, BERLIN) > 0.55 && clock.good(found.to - HOUR, SAO_PAULO) > 0.55);
const apart = [BERLIN, TOKYO], equal = clock.best(clock.week(now, "Europe/Berlin", apart, []), now), starred = clock.best(clock.week(now, "Europe/Berlin", [BERLIN, place("Asia/Tokyo", "JP", true)], []), now);
assert.ok(clock.good(starred.from + HOUR, TOKYO) >= clock.good(equal.from + HOUR, TOKYO));
assert.equal(clock.best(clock.week(now, "Europe/Berlin", [], []), now), null);

// The streamer's own streams: more viewers than usual at three in the afternoon make that hour better, a single stream hardly does.
const at = function (day, hour, viewers) { return { at: utc("2026-01-" + String(day).padStart(2, "0") + "T00:00") / 1000 + (hour - 1) * 3600, viewers: viewers }; };
const many = []; for (let day = 1; day <= 13; day++) many.push(at(day, 15, 90), at(day, 20, 30));
const learned = clock.habit(many, "Europe/Berlin"), little = clock.habit(many.slice(0, 6), "Europe/Berlin");
assert.ok(learned(2, 15) > 1.2 && learned(2, 20) < 0.85 && learned(2, 4) === 1);
assert.ok(little(2, 15) < learned(2, 15) && clock.habit([], "Europe/Berlin")(0, 0) === 1 && clock.habit(many.slice(0, 4), "Europe/Berlin")(2, 15) === 1);

// What a streamer is told after their own streams. Every evening from 19 to 23 h, or whatever ``shape`` says: [first hour, last hour, viewers].
const story = function (days, shape, more) {
  const hours = (more || []).slice();
  for (let day = 0; day < days; day++) shape.forEach(function (part) { for (let hour = part[0]; hour < part[1]; hour++) hours.push({ at: utc("2025-11-01T00:00") / 1000 + day * 86400 + (hour - 1) * 3600, viewers: part[2], share: part[3] || 1 }); });
  const cells = clock.week(now, "Europe/Berlin", [BERLIN], hours);
  return [0, 1, 2, 5, 6].map(function (day) { return clock.bestOf(cells, day, 0); }).map(function (found) { return clock.at(found.from, "Europe/Berlin").hour + "-" + clock.at(found.to, "Europe/Berlin").hour; });
};
assert.deepEqual(story(50, [[19, 23, 40]]).slice(0, 2), ["19-23", "19-23"]);
const lucky = [2, 3].map(function (hour) { return { at: utc("2025-12-10T00:00") / 1000 + (hour - 1) * 3600, viewers: 5000, share: 1 }; });
assert.deepEqual(story(50, [[19, 23, 40]], lucky).slice(0, 2), ["19-23", "19-23"], "one lucky night does not move the evenings");
assert.deepEqual(story(20, [[19, 23, 40]], lucky.slice(0, 1)).slice(0, 2), ["19-23", "19-23"]);
assert.deepEqual(story(50, [[13, 17, 300], [19, 23, 30]]).slice(0, 2), ["13-17", "13-17"], "ten times as many viewers in the afternoon count");
assert.deepEqual(story(1, [[19, 22, 20], [22, 23, 150]]).slice(0, 2), ["19-23", "19-23"], "a single stream says nothing yet");
// Clocks off by three quarters of an hour: the server's hours are cut elsewhere, and the advice is the same all the same.
["Europe/Berlin", "Asia/Kathmandu", "Asia/Kolkata"].forEach(function (zone) {
  const offset = { "Europe/Berlin": 1, "Asia/Kathmandu": 5.75, "Asia/Kolkata": 5.5 }[zone], hours = [];
  for (let day = 0; day < 60; day++) [[16, 100], [17, 100], [20, 40], [21, 40]].forEach(function (one) { hours.push({ at: Math.floor(utc("2025-11-01T00:00") / 3600000 + day * 24 + one[0] - offset + 0.01) * 3600, viewers: one[1] }); });
  const own = clock.habit(hours, zone);
  assert.ok(own(2, 17) > 1.2 && own(2, 21) < 0.9 && own(2, 13) === 1, zone);
});

// The one audience that sleeps is told about, also when the others are many.
const three = [BERLIN, place("Europe/Vienna", "AT"), place("Europe/Zurich", "CH")], far = three.concat(place("Australia/Sydney", "AU"));
const suits = function (places) { const cells = clock.week(now, "Europe/Berlin", places, []); return clock.worst(cells, clock.best(cells, now)); };
assert.ok(suits(three) > 0.8 && suits(far) < 0.45);

// Midnight belongs to the next day, and the weekend of Afghanistan begins on Thursday.
assert.ok(Math.abs(clock.good(utc("2026-01-16T22:59"), BERLIN) - clock.good(utc("2026-01-16T23:00"), BERLIN)) < 0.02);
assert.ok(Math.abs(clock.good(utc("2026-01-18T22:59"), BERLIN) - clock.good(utc("2026-01-18T23:00"), BERLIN)) < 0.02);
assert.equal(clock.doing(utc("2026-01-16T07:00"), place("Asia/Kabul", "AF")), "day off");

// The night in which the clocks change has 23 or 25 hours. No hour is missing or doubled, and every day begins at its midnight,
// also when the week is looked at in the evening of that day.
[["2026-03-28T12:00", 1, 23], ["2026-03-29T18:00", 0, 23], ["2026-10-24T12:00", 1, 25], ["2026-10-25T18:00", 0, 25]].forEach(function (test) {
  const cells = clock.week(utc(test[0]), "Europe/Berlin", [BERLIN], []);
  assert.ok(cells.every(function (cell, index) { return index === 0 || cell.at - cells[index - 1].at === HOUR; }), test[0]);
  for (let day = 0; day < 7; day++) {
    const line = cells.filter(function (cell) { return cell.day === day; });
    assert.deepEqual([line.length, line[0].hour, line[line.length - 1].hour], [day === test[1] ? test[2] : 24, 0, 23], test[0] + " day " + day);
  }
});
void INDIA;
console.log("world clock: all good");
