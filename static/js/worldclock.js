/* World Clock: what time it is somewhere, how likely people there watch a live stream at that hour, and which hours suit all chosen
   audiences. Arithmetic and names only, for the dashboard (dashboard/clock.js), the Companion (companion/clock.js) and
   tests/worldclock_check.js, which runs it without a page. The browser knows the time zones. */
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
  const HOUR = 3600000;
  /** How many people that are, in five steps from hardly anybody (0) to most (4). */
  function step(score) { return score < 0.25 ? 0 : score < 0.45 ? 1 : score < 0.62 ? 2 : score < 0.8 ? 3 : 4; }
  /** Names and times in the words of one language, for a streamer who lives in the zone ``home``. */
  function words(lang, home) {
    const names = (function () { try { return new Intl.DisplayNames([lang, "en"], { type: "region" }); } catch (error) { return null; } })();
    const country = function (code) { try { return (names && names.of(code)) || code; } catch (error) { return code; } };
    const cityOf = function (zone) { return zone.split("/").pop().replace(/_/g, " "); };
    const several = function (code) { const found = PLACES.find(function (entry) { return entry.country === code; }); return Boolean(found && found.zones.length > 1); };
    const nameOf = function (place) { return country(place.country) + (several(place.country) ? " · " + cityOf(place.zone) : ""); };
    const writers = new Map();                                    // making one takes long, and a week with twelve audiences needs thousands of times
    function writer(language, zone, options) {
      const key = [language, zone, JSON.stringify(options)].join(" ");
      if (!writers.has(key)) {
        const maker = format(zone);                                // it found the name this browser knows the zone by
        writers.set(key, new Intl.DateTimeFormat(language, Object.assign({ timeZone: maker ? maker.resolvedOptions().timeZone : zone }, options)));
      }
      return writers.get(key);
    }
    const time = function (ms, zone) { return writer(undefined, zone, { hour: "numeric", minute: "2-digit" }).format(ms); };      // 24 hours or AM and PM, as this device writes it
    const dayName = function (ms, style, zone) { return writer(lang, zone || home, { weekday: style || "long" }).format(ms); };
    const span = function (from, to, zone) { return time(from, zone) + "–" + time(to, zone); };
    /** 16 or 4 PM: an hour of the day, as short as this device writes it. */
    const hourName = function (hour) { return writer(undefined, "UTC", { hour: "numeric" }).format(hour * HOUR).replace(/^\D*(\d+)\D*$/, function (all, digits) { return /[ap]/i.test(all) ? all.replace(/\s+/g, "") : digits.padStart(2, "0"); }); };
    /** Which day it is there, if it is another one than here. */
    function dayWord(ms, zone) {
      const difference = at(ms, zone).day - at(ms, home).day;
      if (difference === 1) return "tomorrow";
      if (difference === -1) return "yesterday";
      return "";
    }
    /** When the evening of an audience begins and ends in the streamer's own time. */
    function primeTime(place, now) {
      const start = now - now % HOUR - 12 * HOUR;
      for (let hour = 0; hour < 48; hour++) {
        const when = start + hour * HOUR;
        for (let quarter = 0; quarter < 4; quarter++) {                     // some zones are off by half or a quarter of an hour
          const moment = when + quarter * HOUR / 4, there = at(moment, place.zone);
          if (there.hour === 19 && there.minute === 0 && moment + 4 * HOUR > now) return { from: moment, to: moment + 4 * HOUR };
        }
      }
      return null;
    }
    /** What a stretch of time is for each audience, in its own time. There it may be another day. */
    function there(places, from, to) { return places.map(function (place) { return country(place.country) + (several(place.country) ? " (" + cityOf(place.zone) + ")" : "") + " "
      + (at(from, place.zone).day !== at(from, home).day ? dayName(from, "short", place.zone) + " " : "") + span(from, to, place.zone); }); }
    return { country: country, cityOf: cityOf, nameOf: nameOf, time: time, dayName: dayName, span: span, hourName: hourName, dayWord: dayWord, primeTime: primeTime, there: there };
  }
  /** All there is to say about the next seven days: their hours, the best of today, of the week and of each day; whether the best of today
   *  begins after midnight, and whether the audiences are too far apart for one hour that suits them all. */
  function plan(now, home, places, hours) {
    const cells = week(now, home, places, hours), today = tonight(cells, now), top = best(cells, now);
    return { cells: cells, today: today, top: top, daily: Array.from({ length: 7 }, function (_none, day) { return bestOf(cells, day, now); }),
      later: Boolean(today) && at(today.from, home).day !== at(now, home).day, apart: places.length > 1 && (!top || worst(cells, top) < 0.45) };
  }
  /** Every place that can be chosen and is not yet, in the order of its name. */
  function open(places, name, lang) {
    const list = [];
    PLACES.forEach(function (entry) { entry.zones.forEach(function (zone) { if (!places.some(function (place) { return place.zone === zone && place.country === entry.country; })) list.push({ country: entry.country, zone: zone }); }); });
    return list.sort(function (a, b) { return name(a).localeCompare(name(b), lang); });
  }
  return { PLACES: PLACES, at: at, good: good, habit: habit, together: together, week: week, best: best, bestOf: bestOf, tonight: tonight, worst: worst, ENOUGH: ENOUGH, doing: doing, weekend: weekend, step: step, words: words, plan: plan, open: open };
})();
if (typeof module !== "undefined") module.exports = WorldClock;
