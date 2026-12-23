/* World Clock tab, and the clocks on the Live page.
   The first part is arithmetic only, so tests/worldclock_check.js can run it without a page: what time it is somewhere, how likely
   people there watch a live stream at that hour, and which hours suit all chosen audiences. The browser knows the time zones. */
"use strict";
const WorldClock = (function () {
  // Countries with their main time zones, from the public domain table of the tz database (zone.tab).
  const PLACES = `AD Europe/Andorra; AE Asia/Dubai; AF Asia/Kabul; AG America/Antigua; AI America/Anguilla; AL Europe/Tirane; AM Asia/Yerevan; AO Africa/Luanda; AR America/Argentina/Buenos_Aires; AS Pacific/Pago_Pago; 
    AT Europe/Vienna; AU Australia/Sydney Australia/Brisbane Australia/Adelaide Australia/Darwin Australia/Perth; AW America/Aruba; AZ Asia/Baku; BA Europe/Sarajevo; BB America/Barbados; BD Asia/Dhaka; 
    BE Europe/Brussels; BF Africa/Ouagadougou; BG Europe/Sofia; BH Asia/Bahrain; BI Africa/Bujumbura; BJ Africa/Porto-Novo; BM Atlantic/Bermuda; BN Asia/Brunei; BO America/La_Paz; BQ America/Kralendijk; 
    BR America/Sao_Paulo America/Manaus America/Rio_Branco; BS America/Nassau; BT Asia/Thimphu; BW Africa/Gaborone; BY Europe/Minsk; BZ America/Belize; 
    CA America/Toronto America/Winnipeg America/Edmonton America/Vancouver America/Halifax America/St_Johns; CD Africa/Kinshasa Africa/Lubumbashi; CF Africa/Bangui; CG Africa/Brazzaville; CH Europe/Zurich; 
    CI Africa/Abidjan; CK Pacific/Rarotonga; CL America/Santiago; CM Africa/Douala; CN Asia/Shanghai; CO America/Bogota; CR America/Costa_Rica; CU America/Havana; CV Atlantic/Cape_Verde; 
    CW America/Curacao; CY Asia/Nicosia; CZ Europe/Prague; DE Europe/Berlin; DJ Africa/Djibouti; DK Europe/Copenhagen; DM America/Dominica; DO America/Santo_Domingo; DZ Africa/Algiers; 
    EC America/Guayaquil; EE Europe/Tallinn; EG Africa/Cairo; ER Africa/Asmara; ES Europe/Madrid Atlantic/Canary; ET Africa/Addis_Ababa; FI Europe/Helsinki; FJ Pacific/Fiji; FM Pacific/Pohnpei; 
    FO Atlantic/Faroe; FR Europe/Paris; GA Africa/Libreville; GB Europe/London; GD America/Grenada; GE Asia/Tbilisi; GF America/Cayenne; GG Europe/Guernsey; GH Africa/Accra; GI Europe/Gibraltar; 
    GL America/Nuuk; GM Africa/Banjul; GN Africa/Conakry; GP America/Guadeloupe; GQ Africa/Malabo; GR Europe/Athens; GT America/Guatemala; GU Pacific/Guam; GW Africa/Bissau; GY America/Guyana; 
    HK Asia/Hong_Kong; HN America/Tegucigalpa; HR Europe/Zagreb; HT America/Port-au-Prince; HU Europe/Budapest; ID Asia/Jakarta Asia/Makassar Asia/Jayapura; IE Europe/Dublin; IL Asia/Jerusalem; 
    IM Europe/Isle_of_Man; IN Asia/Kolkata; IQ Asia/Baghdad; IR Asia/Tehran; IS Atlantic/Reykjavik; IT Europe/Rome; JE Europe/Jersey; JM America/Jamaica; JO Asia/Amman; JP Asia/Tokyo; KE Africa/Nairobi; 
    KG Asia/Bishkek; KH Asia/Phnom_Penh; KI Pacific/Tarawa; KM Indian/Comoro; KN America/St_Kitts; KP Asia/Pyongyang; KR Asia/Seoul; KW Asia/Kuwait; KY America/Cayman; KZ Asia/Almaty; LA Asia/Vientiane; 
    LB Asia/Beirut; LC America/St_Lucia; LI Europe/Vaduz; LK Asia/Colombo; LR Africa/Monrovia; LS Africa/Maseru; LT Europe/Vilnius; LU Europe/Luxembourg; LV Europe/Riga; LY Africa/Tripoli; 
    MA Africa/Casablanca; MC Europe/Monaco; MD Europe/Chisinau; ME Europe/Podgorica; MG Indian/Antananarivo; MH Pacific/Majuro; MK Europe/Skopje; ML Africa/Bamako; MM Asia/Yangon; MN Asia/Ulaanbaatar; 
    MO Asia/Macau; MP Pacific/Saipan; MQ America/Martinique; MR Africa/Nouakchott; MS America/Montserrat; MT Europe/Malta; MU Indian/Mauritius; MV Indian/Maldives; MW Africa/Blantyre; 
    MX America/Mexico_City America/Cancun America/Hermosillo America/Tijuana; MY Asia/Kuala_Lumpur; MZ Africa/Maputo; NA Africa/Windhoek; NC Pacific/Noumea; NE Africa/Niamey; NG Africa/Lagos; 
    NI America/Managua; NL Europe/Amsterdam; NO Europe/Oslo; NP Asia/Kathmandu; NR Pacific/Nauru; NZ Pacific/Auckland; OM Asia/Muscat; PA America/Panama; PE America/Lima; PF Pacific/Tahiti; 
    PG Pacific/Port_Moresby; PH Asia/Manila; PK Asia/Karachi; PL Europe/Warsaw; PR America/Puerto_Rico; PS Asia/Gaza; PT Europe/Lisbon Atlantic/Azores; PW Pacific/Palau; PY America/Asuncion; QA Asia/Qatar; 
    RE Indian/Reunion; RO Europe/Bucharest; RS Europe/Belgrade; 
    RU Europe/Moscow Europe/Kaliningrad Europe/Samara Asia/Yekaterinburg Asia/Omsk Asia/Novosibirsk Asia/Irkutsk Asia/Yakutsk Asia/Vladivostok Asia/Kamchatka; RW Africa/Kigali; SA Asia/Riyadh; 
    SB Pacific/Guadalcanal; SC Indian/Mahe; SD Africa/Khartoum; SE Europe/Stockholm; SG Asia/Singapore; SI Europe/Ljubljana; SK Europe/Bratislava; SL Africa/Freetown; SM Europe/San_Marino; SN Africa/Dakar; 
    SO Africa/Mogadishu; SR America/Paramaribo; SS Africa/Juba; ST Africa/Sao_Tome; SV America/El_Salvador; SX America/Lower_Princes; SY Asia/Damascus; SZ Africa/Mbabane; TC America/Grand_Turk; 
    TD Africa/Ndjamena; TG Africa/Lome; TH Asia/Bangkok; TJ Asia/Dushanbe; TL Asia/Dili; TM Asia/Ashgabat; TN Africa/Tunis; TO Pacific/Tongatapu; TR Europe/Istanbul; TT America/Port_of_Spain; 
    TV Pacific/Funafuti; TW Asia/Taipei; TZ Africa/Dar_es_Salaam; UA Europe/Kyiv; UG Africa/Kampala; 
    US America/New_York America/Chicago America/Denver America/Los_Angeles America/Anchorage Pacific/Honolulu; UY America/Montevideo; UZ Asia/Tashkent; VA Europe/Vatican; VC America/St_Vincent; 
    VE America/Caracas; VG America/Tortola; VI America/St_Thomas; VN Asia/Ho_Chi_Minh; VU Pacific/Efate; WS Pacific/Apia; YE Asia/Aden; YT Indian/Mayotte; ZA Africa/Johannesburg; ZM Africa/Lusaka; 
    ZW Africa/Harare`
    .split(/;\s*/).map(function (entry) { const parts = entry.split(" "); return { country: parts[0], zones: parts.slice(1) }; });
  // Where the weekend is Friday and Saturday (Monday is 0). In Iran it is Friday, in Afghanistan Thursday and Friday.
  const FRIDAY_SATURDAY = `DZ BH BD EG IQ IL JO KW LY MV OM PS QA SA SD SY YE`.split(" ");
  const weekend = function (country) { return country === "IR" ? [4] : country === "AF" ? [3, 4] : FRIDAY_SATURDAY.indexOf(country) !== -1 ? [4, 5] : [5, 6]; };

  // A rule of thumb for how many people open live streams at each hour of their own day, 0 to 1: few at night, some at noon, most
  // between seven and ten in the evening; on free days earlier and longer.
  const WORKDAY = [.42, .24, .12, .06, .04, .05, .1, .18, .2, .18, .19, .23, .33, .32, .29, .36, .47, .6, .77, .92, 1, 1, .88, .66];
  const FREE_DAY = [.58, .4, .22, .1, .05, .05, .07, .12, .2, .32, .43, .5, .56, .6, .63, .67, .71, .77, .86, .95, 1, 1, .92, .76];

  const ALIAS = { "Europe/Kyiv": "Europe/Kiev", "America/Nuuk": "America/Godthab" };      // older browsers know only the old name
  const formats = {};
  function format(zone) {
    if (formats[zone] === undefined) {
      const make = function (name) { return new Intl.DateTimeFormat("en-US", { timeZone: name, hourCycle: "h23", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }); };
      formats[zone] = null;
      [zone, ALIAS[zone]].forEach(function (name) { if (name && !formats[zone]) try { formats[zone] = make(name); } catch (error) { /* this browser does not know it */ } });
    }
    return formats[zone];
  }
  const DAYS = `Mon Tue Wed Thu Fri Sat Sun`.split(" ");
  /** The time in a zone: hour, minute, weekday (Monday is 0) and the day as a number that grows by one each day. Null if the browser does not know the zone. */
  function at(ms, zone) {
    const maker = format(zone);
    if (!maker) return null;
    const found = {};
    maker.formatToParts(new Date(ms)).forEach(function (part) { found[part.type] = part.value; });
    return { hour: Number(found.hour) % 24, minute: Number(found.minute), weekday: DAYS.indexOf(found.weekday), day: Math.floor(Date.UTC(Number(found.year), Number(found.month) - 1, Number(found.day)) / 86400000) };
  }
  /** How good a moment is for one audience, 0 to 1. */
  function good(ms, place) {
    const time = at(ms, place.zone);
    if (!time) return 0;
    const free = weekend(place.country), today = free.indexOf(time.weekday) !== -1, tomorrow = free.indexOf((time.weekday + 1) % 7) !== -1;
    // The evening before a free day is long, the evening before a working day is not.
    const curve = function (hour) { return hour >= 18 ? (tomorrow ? FREE_DAY : WORKDAY) : (today ? FREE_DAY : WORKDAY); };
    const next = (time.hour + 1) % 24, share = time.minute / 60, midnight = tomorrow ? FREE_DAY : WORKDAY;      // the next midnight belongs to the next day
    return curve(time.hour)[time.hour] * (1 - share) + (next ? curve(next) : midnight)[next] * share;
  }
  const ENOUGH = 5;      // hours of own streams that say anything at all
  /** How the streamer's own streams went at this hour of the week, compared with what is usual for them: 1 is as usual. Few streams say
   *  little, so they weigh little. Viewers are compared by how many times more or fewer they are (on a logarithmic scale), or one lucky
   *  stream with a hundred times as many would make every normal evening look bad. */
  function habit(hours, zone) {
    const sum = {}, count = {};
    let all = 0, weights = 0;
    if (hours.length < ENOUGH) return function () { return 1; };
    hours.forEach(function (hour) {
      const time = at(hour.at * 1000 + 1800000, zone);                 // the server's hours begin elsewhere where clocks are off by half an hour: their middle counts
      if (!time || hour.viewers <= 0) return;
      const value = Math.log(hour.viewers), part = hour.share === undefined ? 1 : hour.share;
      // The same hour of the day counts fully on the same weekday and a little on the others.
      for (let day = 0; day < 7; day++) { const key = day * 24 + time.hour, weight = (day === time.weekday ? 1 : 0.25) * part; sum[key] = (sum[key] || 0) + value * weight; count[key] = (count[key] || 0) + weight; }
      all += value * part;
      weights += part;
    });
    const usual = weights ? all / weights : 0;
    return function (weekday, hour) {
      const key = weekday * 24 + hour;
      if (!count[key]) return 1;
      return Math.max(0.33, Math.min(3, Math.exp((sum[key] - usual * count[key]) / (count[key] + 2))));
    };
  }
  /** One moment for all audiences together. Being good for everybody counts a little more than being perfect for one. */
  function together(ms, places, own) {
    if (!places.length) return 0;
    let sum = 0, weights = 0, least = 1;
    const each = places.map(function (place) { const value = good(ms, place), weight = place.main ? 2 : 1; sum += value * weight; weights += weight; least = Math.min(least, value); return value; });
    return { score: Math.min(1, (0.85 * sum / weights + 0.15 * least) * (own || 1)), each: each };
  }
  /** The next seven days, hour by hour, beginning with midnight today in the zone of the streamer. A day in which the clocks change
   *  has 23 or 25 hours, so whoever wants the hours of one day takes those with its `day`. */
  function week(ms, home, places, hours) {
    const now = at(ms, home), own = habit(hours || [], home), cells = [];
    let start = ms - (now.hour * 60 + now.minute) * 60000 - ms % 60000;
    const first = at(start, home);                                       // not midnight if the clocks have changed since then
    start += (first.day < now.day ? 24 - first.hour : -first.hour) * 3600000;
    for (let when = start; ; when += 3600000) {
      const time = at(when, home);
      if (time.day - now.day > 6) return cells;
      const found = together(when, places, own(time.weekday, time.hour));
      cells.push({ at: when, hour: time.hour, weekday: time.weekday, day: time.day - now.day, score: found ? found.score : 0, each: found ? found.each : [] });
    }
  }
  /** The best stretch of up to four hours in a list of hours that follow each other, or null if none is any good. ``starts`` says in
   *  which of them it may begin, so that one that begins late in the evening can go on after midnight. */
  function best(cells, from, starts) {
    const usable = cells.filter(function (cell) { return cell.at + 1800000 > (from || 0); });      // of the hour that runs, half has to be left
    let found = null;
    const top = Math.max.apply(null, usable.filter(starts || Boolean).map(function (cell) { return cell.score; }).concat(0));
    if (top < 0.35) return null;
    usable.forEach(function (begin, first) {
      if (starts && !starts(begin)) return;
      let sum = 0;
      for (let length = 1; length <= 4 && first + length <= usable.length; length++) {
        const cell = usable[first + length - 1];
        if (cell.score < top * 0.8) break;
        sum += cell.score;
        if (!found || sum > found.sum + 1e-9) found = { from: usable[first].at, to: cell.at + 3600000, sum: sum, score: sum / length };
      }
    });
    return found;
  }
  /** The best stretch that begins on one day of the week. */
  function bestOf(cells, day, from) {
    const first = cells.findIndex(function (cell) { return cell.day === day; }), next = cells.findIndex(function (cell) { return cell.day > day; });
    return best(cells.slice(first, next < 0 ? undefined : next + 3), from, function (cell) { return cell.day === day; });
  }
  /** The best that is left of today. The night after it belongs to it as well: for an audience further west it is their evening. Null if
   *  nothing that is left comes near the best of the week. */
  function tonight(cells, from) {
    const found = best(cells.filter(function (cell) { return cell.day === 0 || (cell.day === 1 && cell.hour < 5); }), from), top = best(cells, from);
    return found && found.score >= 0.7 * top.score ? found : null;
  }
  /** Whether one of the audiences sleeps while the others watch: how good the hours of this stretch are for the one that comes off worst. */
  function worst(cells, found) {
    const inside = cells.filter(function (cell) { return cell.at >= found.from && cell.at < found.to; });
    return Math.min.apply(null, inside[0].each.map(function (_value, index) { return inside.reduce(function (sum, cell) { return sum + cell.each[index]; }, 0) / inside.length; }));
  }
  /** What most people there are doing. */
  function doing(ms, place) {
    const time = at(ms, place.zone);
    if (!time) return "";
    const free = weekend(place.country).indexOf(time.weekday) !== -1, hour = time.hour;
    if (hour < 6) return "asleep";
    if (hour < 8) return free ? "asleep" : "waking up";
    if (hour < 15) return free ? "day off" : "at school or work";
    if (hour < 18) return free ? "day off" : "coming home";
    return hour < 23 ? "prime time" : "going to bed";
  }
  return { PLACES: PLACES, at: at, good: good, habit: habit, together: together, week: week, best: best, bestOf: bestOf, tonight: tonight, worst: worst, ENOUGH: ENOUGH, doing: doing, weekend: weekend };
})();
if (typeof module !== "undefined") module.exports = WorldClock;

if (typeof TN !== "undefined") (function () {
  const { $, $$, html, setHTML, api, post } = TN;
  const HOME = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", HOUR = 3600000;
  let config = { places: [], on_live: false }, hours = [], languages = [], most = 12, loaded = false;
  const names = (function () { try { return new Intl.DisplayNames([TN.lang, "en"], { type: "region" }); } catch (error) { return null; } })();
  const country = function (code) { try { return (names && names.of(code)) || code; } catch (error) { return code; } };
  const cityOf = function (zone) { return zone.split("/").pop().replace(/_/g, " "); };
  const known = function () { return config.places.filter(function (place) { return WorldClock.at(Date.now(), place.zone); }); };
  const several = function (code) { const found = WorldClock.PLACES.find(function (entry) { return entry.country === code; }); return Boolean(found && found.zones.length > 1); };
  const nameOf = function (place) { return country(place.country) + (several(place.country) ? " · " + cityOf(place.zone) : ""); };
  const writers = new Map();                                      // making one takes long, and a week with twelve audiences needs thousands of times
  function writer(language, zone, options) {
    const key = [language, zone, JSON.stringify(options)].join(" ");
    if (!writers.has(key)) writers.set(key, new Intl.DateTimeFormat(language, Object.assign({ timeZone: zone }, options)));
    return writers.get(key);
  }
  const time = function (ms, zone) { return writer(undefined, zone, { hour: "numeric", minute: "2-digit" }).format(ms); };      // 24 hours or AM and PM, as this computer writes it
  const dayName = function (ms, style, zone) { return writer(TN.lang, zone || HOME, { weekday: style || "long" }).format(ms); };
  const span = function (from, to, zone) { return time(from, zone) + "–" + time(to, zone); };
  const step = function (score) { return score < 0.25 ? 0 : score < 0.45 ? 1 : score < 0.62 ? 2 : score < 0.8 ? 3 : 4; };
  const LEVELS = [TN.t("hardly anybody"), TN.t("few"), TN.t("some"), TN.t("many"), TN.t("most")];
  function dayWord(ms, zone) {
    const difference = WorldClock.at(ms, zone).day - WorldClock.at(ms, HOME).day;
    return difference === 1 ? TN.t("tomorrow") : difference === -1 ? TN.t("yesterday") : "";
  }

  // ── The clocks ───────────────────────────────────────────────────────────
  /** When the evening of an audience begins and ends in the streamer's own time. */
  function primeTime(place, now) {
    const start = now - now % HOUR - 12 * HOUR;
    for (let hour = 0; hour < 48; hour++) {
      const when = start + hour * HOUR;
      for (let quarter = 0; quarter < 4; quarter++) {                       // some zones are off by half or a quarter of an hour
        const moment = when + quarter * HOUR / 4, there = WorldClock.at(moment, place.zone);
        if (there.hour === 19 && there.minute === 0 && moment + 4 * HOUR > now) return { from: moment, to: moment + 4 * HOUR };
      }
    }
    return null;
  }
  function paintPlaces() {
    const now = Date.now(), places = known();
    setHTML("#clock-places", places.length ? html`${places.map(function (place) {
      const prime = primeTime(place, now), day = dayWord(now, place.zone);
      return html`<div class="wc-place" data-id="${place.country} ${place.zone}" data-zone="${place.zone}" data-country="${place.country}">
        <span class="wc-code" data-notranslate>${place.country}</span>
        <div class="wc-name flex-1 font-bold text-white leading-tight break-words" data-notranslate title="${nameOf(place)}" data-own-title>${nameOf(place)}</div>
        <span class="wc-time shrink-0" data-notranslate>${time(now, place.zone)}</span>
        <button type="button" class="tn-icon-btn ${place.main ? "!text-amber-300" : ""}" data-action="clock.main" aria-pressed="${place.main}" title="Counts double: my most important audience"><i class="${place.main ? "fa-solid" : "fa-regular"} fa-star"></i></button>
        <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="clock.remove" title="Remove"><i class="fa-solid fa-xmark"></i></button>
        <div class="wc-under">${day ? html`<b class="text-gray-300">${day}</b> · ` : ""}${TN.t(WorldClock.doing(now, place))}${prime ? html` · ${TN.t("their evening is {0} for you", [span(prime.from, prime.to, HOME)])}` : ""}</div></div>`; })}`
      : html`<p class="tn-hint py-3">Choose the countries you want to reach. You see what time it is there, and when to go live for all of them.</p>`);
  }
  function paintStrip() {
    const now = Date.now(), places = known().sort(function (a, b) { return b.main - a.main; }).slice(0, 5), strip = $("#live-clocks");      // the most important first: in a narrow window not all fit
    strip.classList.toggle("hidden", !config.on_live || !places.length);
    strip.setAttribute("aria-label", [TN.t("World Clock")].concat(places.map(function (place) { return nameOf(place) + " " + time(now, place.zone); })).join(", "));
    if (config.on_live) setHTML(strip, html`${places.map(function (place) { return html`<span class="wc-chip" data-level="${step(WorldClock.good(now, place))}" title="${nameOf(place)}: ${TN.t(WorldClock.doing(now, place))}" data-own-title><b data-notranslate>${place.country}</b><span data-notranslate>${time(now, place.zone)}</span></span>`; })}`);
  }

  // ── When to go live ──────────────────────────────────────────────────────
  function thereTimes(from, to) { return known().map(function (place) { return country(place.country) + (several(place.country) ? " (" + cityOf(place.zone) + ")" : "") + " "
    + (WorldClock.at(from, place.zone).day !== WorldClock.at(from, HOME).day ? dayName(from, "short", place.zone) + " " : "") + span(from, to, place.zone); }); }      // there it may be another day
  function paintWeek() {
    const places = known(), now = Date.now();
    $("#clock-week-card").classList.toggle("hidden", !places.length);
    if (!places.length) return;
    const cells = WorldClock.week(now, HOME, places, hours), today = WorldClock.tonight(cells, now), top = WorldClock.best(cells, now);
    const daily = Array.from({ length: 7 }, function (_none, day) { return WorldClock.bestOf(cells, day, now); }), later = today && WorldClock.at(today.from, HOME).day !== WorldClock.at(now, HOME).day;
    const card = function (label, found, day) {
      return html`<div class="wc-best"><div class="text-xs font-bold text-gray-400">${label}</div>
        ${found ? html`<div class="wc-hours" data-notranslate>${day ? day + " " : ""}${span(found.from, found.to, HOME)}</div><div class="text-xs text-gray-400" data-notranslate>${thereTimes(found.from, found.to).join(" · ")}</div>`
                : html`<div class="text-sm text-gray-300 mt-1">No good hours left today.</div>`}</div>`;
    };
    setHTML("#clock-best", html`${card(TN.t("Best today"), today, later ? dayName(today.from) : "")}${top ? card(TN.t("Best this week"), top, dayName(top.from)) : ""}`);
    $("#clock-apart").classList.toggle("hidden", !(places.length > 1 && (!top || WorldClock.worst(cells, top) < 0.45)));
    const hoursOf = function (day) { return cells.filter(function (cell) { return cell.day === day; }); };
    const inside = function (cell) { return daily.some(function (found) { return found && cell.at >= found.from && cell.at < found.to; }); };
    const axis = function (hour) { return writer(undefined, "UTC", { hour: "numeric" }).format(hour * HOUR).replace(/^\D*(\d+)\D*$/, function (all, digits) { return /[ap]/i.test(all) ? all.replace(/\s+/g, "") : digits.padStart(2, "0"); }); };
    setHTML("#clock-week", html`<div class="wc-row wc-axis" aria-hidden="true"><span></span>${Array.from({ length: 24 }, function (_none, hour) { return html`<span data-notranslate>${hour % 3 ? "" : axis(hour)}</span>`; })}</div>
      ${Array.from({ length: 7 }, function (_none, day) {
        const line = hoursOf(day);
        return html`<div class="wc-row"><span class="wc-day" data-notranslate>${dayName(line[12].at, "short")}</span>${Array.from({ length: 24 }, function (_nothing, hour) {
          const cell = line.find(function (one) { return one.hour === hour; });
          if (!cell) return html`<i class="wc-cell past" data-level="0"></i>`;                    // this night the clocks go forward over it
          const label = dayName(cell.at) + " " + time(cell.at, HOME) + ": " + LEVELS[step(cell.score)] + "\n" + places.map(function (place) { return nameOf(place) + " " + time(cell.at, place.zone); }).join("\n");
          return html`<i class="wc-cell ${inside(cell) ? "best" : ""} ${cell.at <= now && now < cell.at + HOUR ? "now" : ""} ${cell.at + HOUR <= now ? "past" : ""}" data-level="${step(cell.score)}" title="${label}" data-own-title></i>`; })}</div>`; })}`);
    setHTML("#clock-list", html`${Array.from({ length: 7 }, function (_none, day) {
      const line = hoursOf(day), found = daily[day];
      return html`<tr><td class="font-bold text-white" data-notranslate>${dayName(line[12].at)}</td><td class="tabular-nums" data-notranslate>${found ? span(found.from, found.to, HOME) : "–"}</td><td class="text-gray-400" data-notranslate>${found ? thereTimes(found.from, found.to).join(" · ") : ""}</td></tr>`; })}`);
    // How much the streamer's own streams have to say.
    const enough = hours.length >= WorldClock.ENOUGH;
    $("#clock-own").textContent = enough ? TN.t("Your own streams count as well: {0} hours of them so far. Hours in which you had more viewers than usual are rated higher.", [hours.length])
      : TN.t("For now this is a rule of thumb. TikNova notes how many people watch in each hour you are live, and after a few streams that counts as well.");
    $("#clock-forget").classList.toggle("hidden", !enough);
  }
  function paintAdd() {
    const list = [];
    WorldClock.PLACES.forEach(function (entry) { entry.zones.forEach(function (zone) { if (!config.places.some(function (place) { return place.zone === zone && place.country === entry.country; })) list.push({ country: entry.country, zone: zone }); }); });
    list.sort(function (a, b) { return nameOf(a).localeCompare(nameOf(b), TN.lang); });
    setHTML("#clock-add", html`<option value="">Add a country…</option>${list.map(function (place) { return html`<option value="${place.country} ${place.zone}" data-notranslate>${nameOf(place)}</option>`; })}`);
    $("#clock-add").disabled = $("#clock-add-now").disabled = known().length >= most;
    // Languages of the chat are the only hint TikTok leaves about where viewers are.
    const spoken = languages.map(function (entry) { try { return new Intl.DisplayNames([TN.lang, "en"], { type: "language" }).of(entry.language) + " (" + entry.viewers + ")"; } catch (error) { return entry.language; } });
    $("#clock-languages").classList.toggle("hidden", !spoken.length);
    $("#clock-languages-list").textContent = spoken.join(", ");
  }
  function paint() { paintPlaces(); paintWeek(); paintAdd(); paintStrip(); $("#clock-on-live").checked = config.on_live; $("#clock-home").textContent = cityOf(HOME) + ", " + time(Date.now(), HOME); }
  async function load(quiet) { const data = await api("/api/worldclock", { quiet: quiet }); config = data.config; hours = data.hours; languages = data.languages; most = data.most; loaded = true; paintStrip(); }
  /** What was chosen counts at once, so a second press builds on the first one; if it cannot be stored it goes back. Places whose zone this browser does not know are let go. */
  async function save(places) {
    const before = config;
    config = Object.assign({}, config, { places: places });
    paint();
    try { await post("/api/worldclock/config", { places: places }); } catch (error) { config = before; paint(); throw error; }
  }

  TN.tab("clock", { async show() { await load(); paint(); } });
  TN.socket.on("worldclock_updated", function (next) {
    if (JSON.stringify(next) === JSON.stringify(config)) return;    // what this window has just stored stands there already
    config = next;
    paintStrip();
    if (loaded && !$("#section-clock").classList.contains("hidden")) paint();
  });
  TN.socket.on("connect", function () { load(true).catch(function () {}); });
  if (TN.socket.connected) load(true).catch(function () {});
  let minute = "";
  setInterval(function () {                                       // the minutes change on every clock of the world at the same moment
    const next = time(Date.now(), HOME);
    if (next === minute || document.hidden) return;
    minute = next;
    paintStrip();
    if (loaded && !$("#section-clock").classList.contains("hidden")) { paintPlaces(); paintWeek(); $("#clock-home").textContent = cityOf(HOME) + ", " + next; }
  }, 1000);

  const placeOf = function (button) { const row = button.closest("[data-zone]"); return function (place) { return place.zone === row.dataset.zone && place.country === row.dataset.country; }; };
  TN.on("clock.add", async function () {
    const chosen = $("#clock-add").value.split(" ");
    if (chosen.length === 2) await save(known().concat({ zone: chosen[1], country: chosen[0], main: false }));
    else $("#clock-add").focus();
  });
  TN.on("clock.remove", function (button) { const mine = placeOf(button); return save(known().filter(function (place) { return !mine(place); })); });
  TN.on("clock.main", function (button) { const mine = placeOf(button); return save(known().map(function (place) { return mine(place) ? Object.assign({}, place, { main: !place.main }) : place; })); });
  TN.on("clock.onLive", async function (box) { config = (await post("/api/worldclock/config", { on_live: box.checked })).config; paintStrip(); });
  TN.on("clock.open", function () { TN.show("clock"); });
  TN.on("clock.forget", async function () {
    if (!(await TN.confirm({ title: "Forget the numbers of your past streams?", message: "The best times go back to the rule of thumb until new streams have been counted.", confirmText: "Forget" }))) return;
    hours = (await post("/api/worldclock/forget")).hours;
    paintWeek();
  });
})();
