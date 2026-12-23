/* TikNova's own artwork. Every picture the app shows besides the streamer's
   uploads and TikTok's gift pictures is drawn here, as vector art on a
   64 x 64 grid. No emoji are used anywhere in the app.

   ART.svg("heart", 48)   -> SVG markup for the page
   ART.el("heart", 48)    -> a ready element
   ART.image("heart")     -> an Image for canvas effects (see fx.js)
   ART.medal(1)           -> a numbered medal (1 gold, 2 silver, 3 bronze)

   A drawing that has a front is drawn LOOKING TO THE RIGHT (a car, a whale, a swan). Whatever moves it mirrors it
   when it travels to the left, so nothing ever drives or swims backwards: ART.sideways(name) says which ones these
   are, ART.heading(name) which ones point somewhere and turn towards where they go (a rocket, a comet), and
   ART.tumbles(name) which may spin while they fly. All others stay upright. A test keeps the side views facing right.

   Colours come from a small set of gradients, written as url(#G_name). */
(function () {
  "use strict";
  const GRADIENTS = {
    red: ["#ff7b8f", "#e11d48"], pink: ["#ffb3d6", "#ec4899"], gold: ["#fff3b0", "#f59e0b"], orange: ["#ffc078", "#f97316"],
    green: ["#9af5b8", "#16a34a"], blue: ["#9cc9ff", "#2563eb"], cyan: ["#b6f6ff", "#06b6d4"], purple: ["#dcbcff", "#7c3aed"],
    white: ["#ffffff", "#cbd5e1"], brown: ["#dbab77", "#8b5a2b"], gray: ["#d5dde8", "#64748b"], dark: ["#566277", "#0f172a"],
  };
  const A = {};
  A.heart = '<path fill="url(#G_red)" d="M32 57C9 39 3 25 11 14c7-9 18-6 21 3 3-9 14-12 21-3 8 11 2 25-21 43z"/><ellipse cx="21" cy="21" rx="6" ry="4" fill="#fff" opacity=".45" transform="rotate(-30 21 21)"/>';
  A.heart2 = A.heart.replace("G_red", "G_pink");
  A.petal = '<path fill="url(#G_pink)" d="M32 5c17 15 20 36 0 54C12 41 15 20 32 5z"/><path d="M32 14v36" stroke="#fff" stroke-opacity=".35" stroke-width="2" stroke-linecap="round"/>';
  A.rose = '<path fill="url(#G_green)" d="M30 40c-10 2-16 8-18 16 9 1 16-3 20-10zM35 41c9 1 15 6 18 14-9 2-16-1-20-8z"/><circle cx="32" cy="26" r="20" fill="url(#G_red)"/><path d="M32 12c8 0 13 6 12 13-1 6-7 10-13 9-5-1-8-5-7-10 1-4 5-6 8-5 3 1 4 4 3 6" fill="none" stroke="#7f1d3a" stroke-opacity=".55" stroke-width="2.5" stroke-linecap="round"/><path d="M14 22c2 12 10 20 22 22M50 20c0 12-7 20-17 24" fill="none" stroke="#7f1d3a" stroke-opacity=".35" stroke-width="2" stroke-linecap="round"/>';
  A.blossom = '<g fill="url(#G_pink)"><circle cx="32" cy="14" r="11"/><circle cx="49" cy="27" r="11"/><circle cx="43" cy="47" r="11"/><circle cx="21" cy="47" r="11"/><circle cx="15" cy="27" r="11"/></g><circle cx="32" cy="32" r="7" fill="url(#G_gold)"/>';
  A.note = '<g fill="url(#G_cyan)"><path d="M24 10l28-6v34h-6V14l-16 3.500V46h-6z"/><ellipse cx="20" cy="47" rx="10" ry="8"/><ellipse cx="42" cy="39" rx="10" ry="8"/></g>';
  A.note2 = A.note.replace("G_cyan", "G_pink");
  A.headphones = '<path d="M10 40V32a22 22 0 0144 0v8" fill="none" stroke="url(#G_dark)" stroke-width="6" stroke-linecap="round"/><rect x="5" y="36" width="14" height="22" rx="6" fill="url(#G_cyan)"/><rect x="45" y="36" width="14" height="22" rx="6" fill="url(#G_pink)"/>';
  A.gamepad = '<path fill="url(#G_purple)" d="M18 18h28c9 0 14 9 15 22 1 9-4 13-9 9l-8-8H20l-8 8c-5 4-10 0-9-9 1-13 6-22 15-22z"/><path d="M17 30h10M22 25v10" stroke="#fff" stroke-width="4" stroke-linecap="round"/><circle cx="42" cy="27" r="3.500" fill="#fde047"/><circle cx="48" cy="33" r="3.500" fill="#4ade80"/>';
  A.invader = '<path fill="url(#G_green)" d="M16 8h8v8h-8zM40 8h8v8h-8zM16 16h32v8H16zM8 24h48v16H8zM8 40h8v8H8zM48 40h8v8h-8zM16 48h8v8h-8zM40 48h8v8h-8z"/><path fill="#052e16" d="M20 26h8v8h-8zM36 26h8v8h-8z"/>';
  A.doughnut = '<circle cx="32" cy="32" r="17" fill="none" stroke="url(#G_brown)" stroke-width="18"/><circle cx="32" cy="32" r="17.500" fill="none" stroke="url(#G_pink)" stroke-width="11"/><g stroke-width="3" stroke-linecap="round"><path stroke="#fde047" d="M18 20l3 3M47 26l-1 4"/><path stroke="#67e8f9" d="M30 13l4 1M17 39l2-4"/><path stroke="#fff" d="M43 44l3-3M29 50l4 1M46 17l-3 2"/></g>';
  A.icecream = '<path fill="url(#G_brown)" d="M19 30h26L32 60z"/><circle cx="24" cy="22" r="11" fill="url(#G_pink)"/><circle cx="40" cy="22" r="11" fill="url(#G_cyan)"/><circle cx="32" cy="14" r="11" fill="url(#G_white)"/><circle cx="32" cy="5" r="3.500" fill="url(#G_red)"/>';
  A.candy = '<path fill="url(#G_purple)" d="M4 20l14 8v8L4 44zM60 20L46 28v8l14 8z"/><circle cx="32" cy="32" r="16" fill="url(#G_pink)"/><path d="M32 20a12 12 0 108 20" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".8"/>';
  A.sparkle = '<path fill="url(#G_gold)" d="M32 3c2 19 10 27 29 29-19 2-27 10-29 29-2-19-10-27-29-29C22 30 30 22 32 3z"/><circle cx="32" cy="32" r="5" fill="#fff"/>';
  A.star = '<path fill="url(#G_gold)" d="M32 4l8.500 17.500 19.300 2.700-14 13.500 3.400 19.100L32 47.700l-17.200 9.100 3.400-19.100-14-13.500 19.300-2.700z"/><path d="M32 12l5 11" stroke="#fff" stroke-opacity=".6" stroke-width="3" stroke-linecap="round"/>';
  A.balloon = '<ellipse cx="32" cy="25" rx="18" ry="22" fill="url(#G_red)"/><path fill="url(#G_red)" d="M28 46h8l-4 6z"/><path d="M32 52c-4 4 4 6 0 10" fill="none" stroke="#cbd5e1" stroke-width="2"/><ellipse cx="24" cy="16" rx="5" ry="8" fill="#fff" opacity=".4" transform="rotate(-20 24 16)"/>';
  A.popper = '<path fill="url(#G_purple)" d="M8 58l14-36 22 22z"/><path d="M14 44l10 10M18 34l16 16" stroke="#fde047" stroke-width="3"/><g stroke-width="4" stroke-linecap="round"><path stroke="#22d3ee" d="M34 12l2 8"/><path stroke="#f472b6" d="M46 8l-4 9"/><path stroke="#fde047" d="M54 24l-9 3"/><path stroke="#4ade80" d="M52 40l-6-2"/></g><circle cx="56" cy="12" r="3" fill="#f472b6"/><circle cx="26" cy="8" r="3" fill="#4ade80"/>';
  A.banknote = '<rect x="4" y="16" width="56" height="32" rx="5" fill="url(#G_green)"/><rect x="9" y="21" width="46" height="22" rx="3" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="2"/><circle cx="32" cy="32" r="8" fill="#fff" opacity=".85"/><path d="M32 27v10M29 30h5M30 34h5" stroke="#15803d" stroke-width="2" stroke-linecap="round"/>';
  A.coin = '<circle cx="32" cy="32" r="27" fill="url(#G_gold)"/><circle cx="32" cy="32" r="20" fill="none" stroke="#b45309" stroke-opacity=".55" stroke-width="3"/><path fill="#b45309" fill-opacity=".7" d="M32 19l3.800 8 8.700 1.200-6.300 6 1.500 8.600L32 38.700l-7.700 4.100 1.500-8.600-6.300-6 8.700-1.200z"/>';
  A.paw = '<g fill="url(#G_orange)"><ellipse cx="14" cy="26" rx="7" ry="9"/><ellipse cx="27" cy="14" rx="7" ry="9"/><ellipse cx="41" cy="15" rx="7" ry="9"/><ellipse cx="52" cy="28" rx="7" ry="9"/><path d="M32 30c11 0 18 9 18 17 0 9-9 9-18 9s-18 0-18-9c0-8 7-17 18-17z"/></g>';
  A.bone = '<g fill="url(#G_white)" transform="rotate(-30 32 32)"><rect x="16" y="26" width="32" height="12" rx="4"/><circle cx="14" cy="24" r="8"/><circle cx="14" cy="40" r="8"/><circle cx="50" cy="24" r="8"/><circle cx="50" cy="40" r="8"/></g>';
  A.pup = '<path fill="url(#G_brown)" d="M10 14c-6 4-8 14-4 24l8-6zM54 14c6 4 8 14 4 24l-8-6z"/><circle cx="32" cy="34" r="22" fill="url(#G_orange)"/><ellipse cx="32" cy="42" rx="10" ry="8" fill="url(#G_white)"/><circle cx="24" cy="30" r="2.600" fill="#0f172a"/><circle cx="40" cy="30" r="2.600" fill="#0f172a"/><path fill="#0f172a" d="M28 38h8l-4 4z"/>';
  A.planet = '<ellipse cx="32" cy="32" rx="30" ry="9" fill="none" stroke="url(#G_gold)" stroke-width="4" transform="rotate(-20 32 32)"/><circle cx="32" cy="32" r="18" fill="url(#G_purple)"/><path d="M4 42c14 6 38-4 56-20" fill="none" stroke="url(#G_gold)" stroke-width="4" stroke-linecap="round"/><circle cx="25" cy="24" r="4" fill="#fff" opacity=".3"/>';
  A.comet = '<path fill="url(#G_cyan)" opacity=".7" d="M4 6l40 30-10 12z"/><path fill="#fff" opacity=".6" d="M14 14l28 24-6 6z"/><circle cx="44" cy="44" r="13" fill="url(#G_gold)"/><circle cx="40" cy="40" r="4" fill="#fff" opacity=".6"/>';
  A.lion = '<path fill="url(#G_orange)" d="M32 2l6 8 9-4 2 10 10 1-3 9 8 6-7 6 4 9-10 2-1 10-9-4-6 8-6-8-9 4-1-10-10-2 4-9-7-6 8-6-3-9 10-1 2-10 9 4z"/><circle cx="32" cy="33" r="17" fill="url(#G_gold)"/><circle cx="25" cy="30" r="2.600" fill="#422006"/><circle cx="39" cy="30" r="2.600" fill="#422006"/><path fill="#7c2d12" d="M28 36h8l-4 5z"/><path d="M32 41c-2 4-6 4-8 2M32 41c2 4 6 4 8 2" fill="none" stroke="#7c2d12" stroke-width="2" stroke-linecap="round"/>';
  A.crown = '<path fill="url(#G_gold)" d="M8 46L4 18l15 11L32 8l13 21 15-11-4 28z"/><rect x="8" y="46" width="48" height="9" rx="3" fill="url(#G_orange)"/><circle cx="32" cy="38" r="4" fill="#ef4444"/><circle cx="18" cy="40" r="3" fill="#22d3ee"/><circle cx="46" cy="40" r="3" fill="#22d3ee"/><circle cx="4" cy="17" r="4" fill="url(#G_gold)"/><circle cx="32" cy="7" r="4" fill="url(#G_gold)"/><circle cx="60" cy="17" r="4" fill="url(#G_gold)"/>';
  A.flame = '<path fill="url(#G_orange)" d="M33 3c3 12 17 18 17 35 0 12-8 22-18 22S14 50 14 38c0-8 5-13 8-18 2 6 4 8 7 9-1-10 0-18 4-26z"/><path fill="url(#G_gold)" d="M33 30c2 6 8 9 8 17 0 6-4 11-9 11s-9-5-9-11c0-4 2-7 4-9 1 3 2 4 4 5-1-5 0-9 2-13z"/>';
  A.bolt = '<path fill="url(#G_gold)" d="M38 2L10 36h16l-6 26 30-36H34z"/>';
  A.car = '<path fill="url(#G_red)" d="M60 40c0-6-4-8-10-9l-9-11c-2-2-4-3-7-3h-13c-3 0-6 1-8 4l-7 10c-4 1-6 4-6 8v5H60z"/><path fill="#bae6fd" d="M40 22h-9v9H47zM27 22h-8l-6 9H27z"/><rect x="54" y="34" width="5.500" height="4.500" rx="2" fill="#fde047"/><rect x="4" y="38" width="3.500" height="4.500" rx="1.500" fill="#7f1d1d"/><circle cx="47" cy="45" r="8" fill="#0f172a"/><circle cx="47" cy="45" r="3.500" fill="#cbd5e1"/><circle cx="17" cy="45" r="8" fill="#0f172a"/><circle cx="17" cy="45" r="3.500" fill="#cbd5e1"/>';
  A.train = '<rect x="2" y="10" width="30" height="7" rx="3" fill="url(#G_dark)"/><rect x="6" y="15" width="22" height="31" rx="3" fill="url(#G_blue)"/><rect x="11" y="21" width="12" height="11" rx="2" fill="#bae6fd"/><circle cx="34" cy="27" r="5" fill="url(#G_gold)"/><rect x="41" y="12" width="9" height="16" rx="2" fill="url(#G_dark)"/><rect x="39" y="9" width="13" height="5" rx="2.500" fill="url(#G_dark)"/><rect x="26" y="26" width="31" height="20" rx="6" fill="url(#G_red)"/><circle cx="56" cy="33" r="3.500" fill="#fde047"/><path fill="url(#G_dark)" d="M51 46h7l6 11H49z"/><circle cx="16" cy="50" r="8" fill="#0f172a"/><circle cx="35" cy="52" r="6" fill="#0f172a"/><circle cx="47" cy="52" r="6" fill="#0f172a"/><path d="M16 52H47" fill="none" stroke="#cbd5e1" stroke-width="2.500" stroke-linecap="round"/><circle cx="16" cy="50" r="3" fill="#fde047"/><circle cx="35" cy="52" r="2.200" fill="#fde047"/><circle cx="47" cy="52" r="2.200" fill="#fde047"/>';
  A.bike = '<circle cx="14" cy="44" r="10" fill="none" stroke="#0f172a" stroke-width="6"/><circle cx="50" cy="44" r="10" fill="none" stroke="#0f172a" stroke-width="6"/><path fill="url(#G_orange)" d="M14 44l10-16h18l8 16H36l-6-8-6 8z"/><path d="M40 28l-4-10h8" fill="none" stroke="#0f172a" stroke-width="4" stroke-linecap="round"/><rect x="20" y="22" width="16" height="6" rx="3" fill="url(#G_dark)"/><circle cx="46" cy="18" r="3" fill="#fde047"/>';
  A.jet = '<path fill="url(#G_white)" d="M2 36l44-10c8-2 16 0 16 5s-8 7-16 7H18z"/><path fill="url(#G_blue)" d="M26 30l-10-20h8l16 18zM24 38l-8 16h7l15-16zM4 36l-2-12h6l6 10z"/><path fill="#0f172a" d="M48 29h8c1 1 1 3 0 4h-8z" opacity=".7"/>';
  A.yacht = '<path fill="url(#G_white)" d="M30 4v40H8z"/><path fill="url(#G_cyan)" d="M34 12l20 32H34z"/><path fill="url(#G_blue)" d="M4 48h59l-13 12H10z"/>';
  A.puff = '<g fill="url(#G_white)" opacity=".9"><circle cx="20" cy="38" r="14"/><circle cx="38" cy="28" r="17"/><circle cx="48" cy="42" r="11"/></g>';
  A.feather = '<path fill="url(#G_white)" d="M52 6c6 14 2 32-12 44-6 5-12 6-18 6 2-6 2-12 6-19C36 22 44 12 52 6z"/><path d="M50 10C40 24 28 40 12 60" fill="none" stroke="#94a3b8" stroke-width="2.500" stroke-linecap="round"/><path d="M40 24l-12 2M34 34l-12 2" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/>';
  A.swan = '<path fill="url(#G_white)" d="M42 8c7 0 11 6 9 13-2 8-10 9-9 16 9 0 17 5 17 12 0 6-8 9-24 9-18 0-30-6-30-18 0-8 6-14 14-14 6 0 10 4 14 4-3-8 1-22 9-22z"/><path fill="url(#G_orange)" d="M51 15l10 3-9 4z"/><circle cx="45" cy="15" r="1.800" fill="#0f172a"/><path d="M30 40c-6-6-16-4-20 2" fill="none" stroke="#cbd5e1" stroke-width="2.500" stroke-linecap="round"/>';
  A.rocket = '<path fill="url(#G_orange)" d="M24 46c-6 2-9 8-9 15 6 0 12-3 15-9zM40 46c6 2 9 8 9 15-6 0-12-3-15-9z"/><path fill="url(#G_white)" d="M32 2c10 8 14 20 14 30 0 8-2 14-5 18H23c-3-4-5-10-5-18C18 22 22 10 32 2z"/><path fill="url(#G_red)" d="M32 2c5 4 8 9 10 14H22c2-5 5-10 10-14z"/><circle cx="32" cy="28" r="7" fill="url(#G_cyan)" stroke="#475569" stroke-width="2.500"/><path fill="url(#G_gold)" d="M26 50h12l-6 13z"/>';
  A.gem = '<path fill="url(#G_cyan)" d="M16 8h32l12 16-28 34L4 24z"/><path fill="#fff" opacity=".45" d="M16 8l8 16H4zM48 8l-8 16h20z"/><path fill="#0e7490" opacity=".35" d="M24 24h16L32 58z"/>';
  A.ring = '<circle cx="32" cy="40" r="17" fill="none" stroke="url(#G_gold)" stroke-width="6"/><path fill="url(#G_cyan)" d="M24 8h16l6 8-14 14-14-14z"/><path fill="#fff" opacity=".5" d="M24 8l4 8h-10z"/>';
  A.shades = '<path fill="url(#G_dark)" d="M2 22h26v10c0 8-4 12-12 12S2 38 2 30zM36 22h26v8c0 8-6 14-14 14s-12-4-12-12z"/><path d="M28 24c2-2 6-2 8 0" fill="none" stroke="#0f172a" stroke-width="4"/><path d="M8 27l8 10M42 27l8 10" stroke="#fff" stroke-opacity=".35" stroke-width="3" stroke-linecap="round"/>';
  A.whale = '<path fill="url(#G_blue)" d="M60 36c0-12-10-20-24-20-12 0-20 6-24 14l-8-10c-2 8 0 14 4 18 2 10 12 16 26 16C50 54 60 47 60 36z"/><path fill="#e0f2fe" d="M54 42c-8 8-28 8-38 0 6 8 14 12 22 12s14-4 16-12z"/><circle cx="48" cy="32" r="2.500" fill="#0f172a"/><path d="M38 14c2-6 6-8 10-8M36 14c-2-6-6-8-10-8" fill="none" stroke="#7dd3fc" stroke-width="3" stroke-linecap="round"/>';
  A.bubble = '<circle cx="32" cy="32" r="24" fill="#bae6fd" fill-opacity=".25" stroke="#e0f2fe" stroke-width="3"/><path d="M18 26a16 16 0 0110-10" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>';
  A.fish = '<path fill="url(#G_orange)" d="M58 32c-8-14-26-18-40-6l-12-10v32L18 38C32 50 50 46 58 32z"/><circle cx="46" cy="29" r="3" fill="#0f172a"/><path d="M34 22c-4 6-4 14 0 20" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="3" stroke-linecap="round"/>';
  A.drop = '<path fill="url(#G_cyan)" d="M32 4c12 16 18 26 18 36a18 18 0 01-36 0c0-10 6-20 18-36z"/><ellipse cx="25" cy="38" rx="4" ry="7" fill="#fff" opacity=".45"/>';
  A.dragon = '<path fill="url(#G_gold)" d="M14 16L8 2l14 8zM50 16l6-14-14 8z"/><path fill="url(#G_green)" d="M10 30c0-12 10-20 22-20s22 8 22 20c0 14-8 26-22 26S10 44 10 30z"/><path fill="#fde047" d="M20 26l10 4-10 4zM44 26l-10 4 10 4z"/><circle cx="23" cy="30" r="1.600" fill="#0f172a"/><circle cx="41" cy="30" r="1.600" fill="#0f172a"/><path fill="#14532d" d="M27 44a2 2 0 104 0zM33 44a2 2 0 104 0z"/><path d="M24 50c5 3 11 3 16 0" fill="none" stroke="#14532d" stroke-width="2.500" stroke-linecap="round"/>';
  A.mic = '<rect x="22" y="4" width="20" height="34" rx="10" fill="url(#G_gray)"/><path d="M22 14h20M22 21h20M22 28h20" stroke="#475569" stroke-width="2"/><path d="M14 30c0 10 8 18 18 18s18-8 18-18" fill="none" stroke="url(#G_dark)" stroke-width="4" stroke-linecap="round"/><path d="M32 48v10M22 60h20" stroke="url(#G_dark)" stroke-width="4" stroke-linecap="round"/>';
  A.guitar = '<path d="M30 38L54 10" stroke="url(#G_brown)" stroke-width="6" stroke-linecap="round"/><path fill="url(#G_orange)" d="M22 34c-8 0-14 6-14 13s6 13 13 13c6 0 10-3 12-8 5 0 9-4 9-9s-4-9-9-9z"/><circle cx="24" cy="46" r="5" fill="#431407"/><path fill="url(#G_dark)" d="M50 4l10 10-6 4-8-8z"/>';
  A.soccer = '<circle cx="32" cy="32" r="27" fill="url(#G_white)"/><path fill="#0f172a" d="M32 20l10 7-4 12H26l-4-12zM32 5l8 4-8 6-8-6zM58 26l1 9-8 5-4-11zM6 26l11 3-4 11-8-5zM20 56l-3-9 9-3 6 9zM44 56l-12-3 6-9 9 3z"/>';
  A.basketball = '<circle cx="32" cy="32" r="27" fill="url(#G_orange)"/><path d="M5 32h54M32 5v54M12 13c10 10 10 28 0 38M52 13c-10 10-10 28 0 38" fill="none" stroke="#431407" stroke-width="2.500"/>';
  A.trophy = '<path d="M16 12H6c0 10 4 16 12 17M48 12h10c0 10-4 16-12 17" fill="none" stroke="url(#G_gold)" stroke-width="5"/><path fill="url(#G_gold)" d="M16 6h32v16c0 12-6 20-16 20S16 34 16 22z"/><rect x="28" y="40" width="8" height="10" fill="url(#G_orange)"/><rect x="18" y="50" width="28" height="9" rx="3" fill="url(#G_brown)"/><path d="M24 12v14" stroke="#fff" stroke-opacity=".5" stroke-width="4" stroke-linecap="round"/>';
  A.glove = '<path fill="url(#G_red)" d="M12 22c-6 0-8 4-8 9s4 8 9 7z"/><path fill="url(#G_red)" d="M14 26c0-12 8-20 20-20 10 0 18 8 18 18v10c0 8-6 14-14 14H26c-8 0-12-6-12-12z"/><rect x="18" y="46" width="28" height="13" rx="4" fill="url(#G_white)"/><path d="M40 12c4 2 6 6 6 10" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="3" stroke-linecap="round"/>';
  A.dumbbell = '<rect x="18" y="28" width="28" height="8" fill="url(#G_gray)"/><rect x="6" y="16" width="10" height="32" rx="3" fill="url(#G_dark)"/><rect x="14" y="20" width="6" height="24" rx="2" fill="url(#G_gray)"/><rect x="48" y="16" width="10" height="32" rx="3" fill="url(#G_dark)"/><rect x="44" y="20" width="6" height="24" rx="2" fill="url(#G_gray)"/>';
  A.mug = '<path d="M46 28h4c5 0 8 3 8 8s-3 8-8 8h-5" fill="none" stroke="url(#G_white)" stroke-width="5"/><path fill="url(#G_white)" d="M8 22h38v20c0 10-8 16-19 16S8 52 8 42z"/><ellipse cx="27" cy="23" rx="17" ry="4" fill="url(#G_brown)"/><path d="M20 14c-3-4 3-6 0-10M32 14c-3-4 3-6 0-10" fill="none" stroke="#e2e8f0" stroke-width="3" stroke-linecap="round" opacity=".8"/>';
  A.cheers = '<g transform="rotate(-14 20 34)"><path fill="url(#G_gold)" d="M8 8h24l-2 18a10 10 0 01-20 0z"/><path d="M20 36v16M12 54h16" stroke="url(#G_white)" stroke-width="4" stroke-linecap="round"/></g><g transform="rotate(14 44 34)"><path fill="url(#G_gold)" d="M32 8h24l-2 18a10 10 0 01-20 0z"/><path d="M44 36v16M36 54h16" stroke="url(#G_white)" stroke-width="4" stroke-linecap="round"/></g><path d="M32 2v6M24 4l3 5M40 4l-3 5" stroke="#fff" stroke-width="3" stroke-linecap="round"/>';
  A.burger = '<path fill="url(#G_orange)" d="M6 28c0-12 12-20 26-20s26 8 26 20z"/><path fill="url(#G_green)" d="M4 30h56l-4 6-6-3-6 4-6-4-6 4-6-4-6 4-6-3z"/><rect x="6" y="36" width="52" height="9" rx="4" fill="url(#G_brown)"/><path fill="url(#G_orange)" d="M6 47h52v3c0 5-4 8-9 8H15c-5 0-9-3-9-8z"/><g fill="#fff" opacity=".8"><ellipse cx="22" cy="17" rx="2.500" ry="1.500"/><ellipse cx="34" cy="13" rx="2.500" ry="1.500"/><ellipse cx="44" cy="19" rx="2.500" ry="1.500"/></g>';
  A.pizza = '<path fill="url(#G_orange)" d="M32 60L4 12c18-10 38-10 56 0z"/><path fill="url(#G_gold)" d="M32 50L12 15c13-6 27-6 40 0z"/><circle cx="26" cy="22" r="4.500" fill="url(#G_red)"/><circle cx="39" cy="24" r="4.500" fill="url(#G_red)"/><circle cx="32" cy="36" r="4.500" fill="url(#G_red)"/>';
  A.unicorn = '<path fill="url(#G_gold)" d="M30 20L40 0l4 22z"/><path fill="url(#G_white)" d="M14 60V40c0-12 8-22 20-22 10 0 18 7 20 16l4 12c1 4-2 7-6 6l-10-2-4 10z"/><path fill="url(#G_pink)" d="M14 60V40c0-9 4-16 10-20-2 8 0 14 2 20s0 14-4 20z"/><path fill="url(#G_purple)" d="M18 26c-6 2-10 8-10 16 4-2 6-6 8-10z"/><circle cx="44" cy="34" r="2.400" fill="#0f172a"/>';
  A.wand = '<path d="M10 54L40 24" stroke="url(#G_dark)" stroke-width="6" stroke-linecap="round"/><path fill="url(#G_gold)" d="M46 2l4 10 11 2-8 7 2 11-9-6-10 5 3-11-8-8 11-1z"/>';
  A.orb = '<circle cx="32" cy="27" r="22" fill="url(#G_purple)"/><path fill="url(#G_gold)" d="M14 52c4-6 32-6 36 0l4 8H10z"/><path d="M20 20a14 14 0 0110-8" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".6"/><path fill="#fff" opacity=".8" d="M36 22l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>';
  A.ghost = '<path fill="url(#G_white)" d="M10 30C10 16 20 6 32 6s22 10 22 24v28l-7-6-7 6-8-6-8 6-7-6-7 6z"/><ellipse cx="24" cy="28" rx="4" ry="6" fill="#0f172a"/><ellipse cx="40" cy="28" rx="4" ry="6" fill="#0f172a"/><ellipse cx="32" cy="42" rx="4" ry="5" fill="#0f172a"/>';
  A.bat = '<path fill="url(#G_dark)" d="M32 22c2-4 4-6 6-6l-1 6c8-8 18-8 26-2-8 2-10 8-10 14-4-4-8-4-10 0-2-4-6-6-11 4-5-10-9-8-11-4-2-4-6-4-10 0 0-6-2-12-10-14 8-6 18-6 26 2l-1-6c2 0 4 2 6 6z"/><circle cx="29" cy="28" r="1.500" fill="#fde047"/><circle cx="35" cy="28" r="1.500" fill="#fde047"/>';
  A.pumpkin = '<path fill="url(#G_green)" d="M30 6h6v10h-6z"/><ellipse cx="32" cy="36" rx="27" ry="22" fill="url(#G_orange)"/><path d="M20 16c-6 10-6 30 0 40M44 16c6 10 6 30 0 40M32 14v44" fill="none" stroke="#9a3412" stroke-opacity=".45" stroke-width="2.500"/><path fill="#431407" d="M18 30l8-4v8zM46 30l-8-4v8zM18 42h28l-4 8-5-4-5 4-5-4-5 4z"/>';
  A.snowflake = '<g stroke="url(#G_cyan)" stroke-width="4" stroke-linecap="round" fill="none"><path d="M32 4v56M8 18l48 28M56 18L8 46"/><path d="M26 10l6 6 6-6M26 54l6-6 6 6M10 26l8-2-2-8M54 38l-8 2 2 8M54 26l-8-2 2-8M10 38l8 2-2 8"/></g>';
  A.tree = '<rect x="27" y="50" width="10" height="10" fill="url(#G_brown)"/><path fill="url(#G_green)" d="M32 8l14 16H38l12 14H40l14 14H10l14-14H14l12-14H18z"/><path fill="url(#G_gold)" d="M32 0l2.400 5 5.500.800-4 3.900.900 5.500L32 12.600l-4.800 2.600.900-5.500-4-3.900 5.500-.800z"/><circle cx="26" cy="29" r="2.500" fill="#f87171"/><circle cx="38" cy="39" r="2.500" fill="#fde047"/><circle cx="26" cy="46" r="2.500" fill="#38bdf8"/>';
  A.giftbox = '<rect x="8" y="26" width="48" height="32" rx="4" fill="url(#G_red)"/><rect x="4" y="16" width="56" height="12" rx="4" fill="url(#G_pink)"/><rect x="27" y="16" width="10" height="42" fill="url(#G_gold)"/><path fill="url(#G_gold)" d="M32 16c-6-12-18-12-16-4 1 4 8 5 16 4zm0 0c6-12 18-12 16-4-1 4-8 5-16 4z"/>';
  A.snowman = '<circle cx="32" cy="44" r="17" fill="url(#G_white)"/><circle cx="32" cy="20" r="12" fill="url(#G_white)"/><rect x="22" y="2" width="20" height="9" rx="2" fill="url(#G_dark)"/><rect x="18" y="9" width="28" height="4" rx="2" fill="url(#G_dark)"/><circle cx="28" cy="19" r="1.800" fill="#0f172a"/><circle cx="36" cy="19" r="1.800" fill="#0f172a"/><path fill="url(#G_orange)" d="M32 22l10 3-10 2z"/><circle cx="32" cy="38" r="2" fill="#0f172a"/><circle cx="32" cy="46" r="2" fill="#0f172a"/><path d="M20 30h24" stroke="url(#G_red)" stroke-width="5" stroke-linecap="round"/>';
  A.leaf = '<path fill="url(#G_green)" d="M54 6c4 22-4 42-22 50C18 62 8 54 8 54s-4-14 6-28C24 12 38 6 54 6z"/><path d="M48 12C34 24 20 40 8 56" fill="none" stroke="#14532d" stroke-opacity=".5" stroke-width="2.500" stroke-linecap="round"/>';
  A.leaf2 = A.leaf.replace("G_green", "G_orange").replace("#14532d", "#7c2d12");
  A.daisy = '<g fill="url(#G_white)"><ellipse cx="32" cy="12" rx="7" ry="11"/><ellipse cx="32" cy="52" rx="7" ry="11"/><ellipse cx="12" cy="32" rx="11" ry="7"/><ellipse cx="52" cy="32" rx="11" ry="7"/><ellipse cx="18" cy="18" rx="7" ry="11" transform="rotate(-45 18 18)"/><ellipse cx="46" cy="46" rx="7" ry="11" transform="rotate(-45 46 46)"/><ellipse cx="46" cy="18" rx="7" ry="11" transform="rotate(45 46 18)"/><ellipse cx="18" cy="46" rx="7" ry="11" transform="rotate(45 18 46)"/></g><circle cx="32" cy="32" r="10" fill="url(#G_gold)"/>';
  A.butterfly = '<g fill="url(#G_purple)"><path d="M30 30C22 10 4 8 4 22c0 10 12 14 26 12z"/><path d="M34 30C42 10 60 8 60 22c0 10-12 14-26 12z"/></g><g fill="url(#G_pink)"><path d="M30 34c-12 0-20 6-18 16 2 8 14 6 18-10z"/><path d="M34 34c12 0 20 6 18 16-2 8-14 6-18-10z"/></g><rect x="30" y="18" width="4" height="34" rx="2" fill="url(#G_dark)"/><path d="M31 18c-2-6-6-8-8-8M33 18c2-6 6-8 8-8" fill="none" stroke="#475569" stroke-width="2" stroke-linecap="round"/>';
  A.rainbow = '<g fill="none" stroke-width="7"><path stroke="#f87171" d="M6 50a26 26 0 0152 0"/><path stroke="#fbbf24" d="M13 50a19 19 0 0138 0"/><path stroke="#4ade80" d="M20 50a12 12 0 0124 0"/><path stroke="#38bdf8" d="M27 50a5 5 0 0110 0"/></g><g fill="url(#G_white)"><circle cx="8" cy="50" r="7"/><circle cx="16" cy="52" r="6"/><circle cx="56" cy="50" r="7"/><circle cx="48" cy="52" r="6"/></g>';
  A.sun = '<g stroke="url(#G_gold)" stroke-width="5" stroke-linecap="round"><path d="M32 2v8M32 54v8M2 32h8M54 32h8M11 11l6 6M47 47l6 6M53 11l-6 6M17 47l-6 6"/></g><circle cx="32" cy="32" r="15" fill="url(#G_gold)"/>';
  A.cloud = '<g fill="url(#G_white)"><circle cx="20" cy="36" r="12"/><circle cx="36" cy="28" r="16"/><circle cx="48" cy="38" r="10"/><rect x="18" y="36" width="32" height="12" rx="6"/></g>';
  // The 3D games: helpers and trouble on a floor that has to be cleaned.
  A.drone = '<ellipse cx="32" cy="50" rx="20" ry="5" fill="#0f172a" opacity=".25"/><path fill="url(#G_white)" d="M8 34c0-7 11-12 24-12s24 5 24 12-11 10-24 10S8 41 8 34z"/><path fill="url(#G_cyan)" d="M20 24a12 10 0 0124 0z"/><path d="M12 36c6 4 34 4 40 0" fill="none" stroke="url(#G_blue)" stroke-width="3.500" stroke-linecap="round"/><circle cx="32" cy="12" r="3.500" fill="url(#G_gold)"/><path d="M32 15v6" stroke="url(#G_gray)" stroke-width="2.500"/>';
  A.crew = '<g fill="url(#G_white)"><ellipse cx="16" cy="24" rx="12" ry="6"/><ellipse cx="46" cy="24" rx="12" ry="6"/><ellipse cx="32" cy="44" rx="14" ry="7"/></g><g fill="url(#G_cyan)"><path d="M10 20a6 5 0 0112 0zM40 20a6 5 0 0112 0zM25 39a7 6 0 0114 0z"/></g><path d="M6 54h52" stroke="url(#G_gold)" stroke-width="3.500" stroke-linecap="round" stroke-dasharray="7 6"/>';
  A.slime = '<path fill="url(#G_green)" d="M8 46c0-16 8-30 24-30s24 14 24 30c0 4-4 6-8 6H16c-4 0-8-2-8-6z"/><ellipse cx="22" cy="28" rx="4" ry="7" fill="#fff" opacity=".35" transform="rotate(20 22 28)"/><circle cx="25" cy="40" r="4.500" fill="#fff"/><circle cx="40" cy="40" r="4.500" fill="#fff"/><circle cx="26" cy="41" r="2" fill="#0f172a"/><circle cx="41" cy="41" r="2" fill="#0f172a"/><circle cx="50" cy="12" r="3.500" fill="url(#G_green)"/><circle cx="14" cy="14" r="2.500" fill="url(#G_green)"/>';
  A.knot = '<circle cx="32" cy="32" r="22" fill="none" stroke="url(#G_gray)" stroke-width="6"/><path d="M12 22c14-10 28 22 40 12M14 44c10-14 30 6 38-14M22 12c-6 16 26 22 18 40" fill="none" stroke="url(#G_red)" stroke-width="4.500" stroke-linecap="round"/>';
  A.plug = '<path d="M22 4v14M42 4v14" stroke="url(#G_gray)" stroke-width="6" stroke-linecap="round"/><path fill="url(#G_dark)" d="M12 18h40v10c0 10-8 18-18 18h-4c-10 0-18-8-18-18z"/><path d="M32 46v14" stroke="url(#G_dark)" stroke-width="6" stroke-linecap="round"/><path d="M6 8l52 50" stroke="url(#G_red)" stroke-width="5" stroke-linecap="round"/>';
  A.hatch = '<rect x="8" y="6" width="48" height="52" rx="8" fill="url(#G_dark)"/><rect x="14" y="12" width="36" height="40" rx="4" fill="url(#G_gray)"/><path d="M32 12v40" stroke="#0f172a" stroke-width="3"/><circle cx="32" cy="32" r="8" fill="url(#G_gold)" stroke="#0f172a" stroke-width="3"/><path d="M8 50l12 8M56 50l-12 8" stroke="url(#G_gold)" stroke-width="4" stroke-linecap="round"/>';
  // Lamplighter: what a gift can do to the night sky.
  A.lantern = '<path d="M24 12a8 8 0 0116 0" fill="none" stroke="url(#G_dark)" stroke-width="4" stroke-linecap="round"/><rect x="20" y="12" width="24" height="7" rx="3" fill="url(#G_dark)"/><path fill="url(#G_gold)" d="M20 20h24l4 26H16z"/><path fill="url(#G_orange)" d="M32 25c4 5 6 8 6 12a6 6 0 01-12 0c0-4 2-7 6-12z"/><path d="M25 24l-3 18" stroke="#fff" stroke-opacity=".5" stroke-width="2.500" stroke-linecap="round"/><rect x="14" y="46" width="36" height="9" rx="3" fill="url(#G_dark)"/>';
  A.nova = '<g stroke="url(#G_gold)" stroke-width="4" stroke-linecap="round"><path d="M32 2v9M32 53v9M2 32h9M53 32h9M11 11l7 7M46 46l7 7M53 11l-7 7M18 46l-7 7"/></g><path fill="url(#G_orange)" d="M32 10c2 13 9 20 22 22-13 2-20 9-22 22-2-13-9-20-22-22 13-2 20-9 22-22z"/><circle cx="32" cy="32" r="8" fill="#fff"/>';
  A.stormcloud = '<g fill="url(#G_dark)"><circle cx="20" cy="32" r="12"/><circle cx="36" cy="24" r="16"/><circle cx="48" cy="34" r="10"/><rect x="18" y="32" width="32" height="12" rx="6"/></g><path d="M25 20a13 13 0 0113-8" fill="none" stroke="#94a3b8" stroke-opacity=".7" stroke-width="2.500" stroke-linecap="round"/><path d="M22 50l-3 8M33 50l-3 8M44 50l-3 8" stroke="url(#G_purple)" stroke-width="3.500" stroke-linecap="round"/>';
  A.blackhole = '<ellipse cx="32" cy="32" rx="29" ry="11" fill="none" stroke="url(#G_orange)" stroke-width="5" transform="rotate(-18 32 32)"/><circle cx="32" cy="32" r="15" fill="#05060f" stroke="url(#G_purple)" stroke-width="4"/><path d="M5 41c15 7 39 1 54-17" fill="none" stroke="url(#G_gold)" stroke-width="4" stroke-linecap="round"/>';
  A.eclipse = '<g stroke="url(#G_gold)" stroke-width="4" stroke-linecap="round"><path d="M32 2v5M32 57v5M2 32h5M57 32h5M10 10l4 4M50 50l4 4M54 10l-4 4M14 50l-4 4"/></g><circle cx="32" cy="32" r="21" fill="url(#G_gold)"/><circle cx="36" cy="30" r="18" fill="#0b1026"/>';
  A.newmoon = '<circle cx="32" cy="32" r="25" fill="#0b1026" stroke="url(#G_gray)" stroke-width="3.500"/><circle cx="24" cy="24" r="4" fill="#1e2a4a"/><circle cx="41" cy="36" r="6" fill="#1e2a4a"/><circle cx="27" cy="43" r="3" fill="#1e2a4a"/><path d="M13 22a22 22 0 0113-12" fill="none" stroke="#cbd5e1" stroke-opacity=".7" stroke-width="2.500" stroke-linecap="round"/>';
  A.thumb = '<rect x="4" y="28" width="12" height="28" rx="4" fill="url(#G_blue)"/><path fill="url(#G_gold)" d="M18 30l10-22c6 0 8 4 7 9l-2 9h17c5 0 7 4 6 8l-4 16c-1 4-4 6-8 6H18z"/>';
  // Symbols for feeds, labels and badges.
  A.share = '<path d="M21 28l20-12M21 36l20 12" stroke="url(#G_purple)" stroke-width="5" stroke-linecap="round"/><g fill="url(#G_purple)"><circle cx="48" cy="12" r="9"/><circle cx="14" cy="32" r="9"/><circle cx="48" cy="52" r="9"/></g>';
  A.join = '<path fill="url(#G_green)" d="M28 6h24c3 0 6 3 6 6v40c0 3-3 6-6 6H28v-8h20V14H28z"/><path d="M6 32h28M24 20l12 12-12 12" fill="none" stroke="url(#G_green)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>';
  A.chat = '<path fill="url(#G_purple)" d="M8 8h48c3 0 6 3 6 6v26c0 3-3 6-6 6H30L16 58V46H8c-3 0-6-3-6-6V14c0-3 3-6 6-6z"/><g fill="#fff"><circle cx="20" cy="27" r="3.500"/><circle cx="32" cy="27" r="3.500"/><circle cx="44" cy="27" r="3.500"/></g>';
  A.wheel = '<circle cx="32" cy="32" r="27" fill="url(#G_cyan)"/><path fill="url(#G_pink)" d="M32 32V5a27 27 0 0123 14zM32 32l23 14a27 27 0 01-23 13zM32 32L9 46a27 27 0 010-28z"/><circle cx="32" cy="32" r="6" fill="url(#G_white)"/>';
  A.bot = '<path d="M32 18V8" stroke="url(#G_green)" stroke-width="4"/><circle cx="32" cy="6" r="4" fill="url(#G_gold)"/><rect x="10" y="18" width="44" height="34" rx="9" fill="url(#G_green)"/><circle cx="23" cy="34" r="5" fill="#fff"/><circle cx="41" cy="34" r="5" fill="#fff"/><circle cx="23" cy="34" r="2" fill="#0f172a"/><circle cx="41" cy="34" r="2" fill="#0f172a"/><rect x="24" y="43" width="16" height="4" rx="2" fill="#14532d"/>';
  A.shield = '<path fill="url(#G_blue)" d="M32 4l22 8v16c0 14-9 24-22 32C19 52 10 42 10 28V12z"/><path d="M22 30l8 8 14-16" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>';
  A.eye = '<path fill="url(#G_white)" d="M2 32C12 16 22 10 32 10s20 6 30 22C52 48 42 54 32 54S12 48 2 32z"/><circle cx="32" cy="32" r="12" fill="url(#G_blue)"/><circle cx="32" cy="32" r="5" fill="#0f172a"/>';

  // Faces for chat reactions.
  const FACE = '<circle cx="32" cy="32" r="27" fill="url(#G_gold)"/><ellipse cx="22" cy="18" rx="9" ry="5" fill="#fff" opacity=".35" transform="rotate(-25 22 18)"/>';
  A.face_smile = FACE + '<circle cx="23" cy="27" r="3.500" fill="#422006"/><circle cx="41" cy="27" r="3.500" fill="#422006"/><path d="M20 38c6 8 18 8 24 0" fill="none" stroke="#422006" stroke-width="3.500" stroke-linecap="round"/>';
  A.face_laugh = FACE + '<path d="M17 28c3-4 8-4 11 0M36 28c3-4 8-4 11 0" fill="none" stroke="#422006" stroke-width="3.500" stroke-linecap="round"/><path fill="#422006" d="M18 36h28c0 9-6 15-14 15s-14-6-14-15z"/><path fill="#fb7185" d="M24 46c4-4 12-4 16 0-4 5-12 5-16 0z"/><path fill="url(#G_cyan)" d="M9 30c-4 6-4 10 0 12 4-2 4-6 0-12zM55 30c4 6 4 10 0 12-4-2-4-6 0-12z"/>';
  A.face_love = FACE + '<g fill="url(#G_red)"><path d="M22 34c-8-6-9-11-6-14 2-2 5-1 6 1 1-2 4-3 6-1 3 3 2 8-6 14z"/><path d="M42 34c-8-6-9-11-6-14 2-2 5-1 6 1 1-2 4-3 6-1 3 3 2 8-6 14z"/></g><path d="M22 41c5 6 15 6 20 0" fill="none" stroke="#422006" stroke-width="3.500" stroke-linecap="round"/>';
  A.face_wow = FACE + '<circle cx="23" cy="25" r="4.500" fill="#422006"/><circle cx="41" cy="25" r="4.500" fill="#422006"/><ellipse cx="32" cy="43" rx="6" ry="8" fill="#422006"/><path d="M17 16l8-3M47 16l-8-3" stroke="#422006" stroke-width="3" stroke-linecap="round"/>';
  A.face_cry = FACE + '<path d="M18 26c3-3 7-3 10 0M36 26c3-3 7-3 10 0" fill="none" stroke="#422006" stroke-width="3.500" stroke-linecap="round"/><path d="M22 46c5-6 15-6 20 0" fill="none" stroke="#422006" stroke-width="3.500" stroke-linecap="round"/><path fill="url(#G_cyan)" d="M22 30c-4 7-4 12 0 14 4-2 4-7 0-14z"/>';
  A.face_cool = FACE + '<path fill="#0f172a" d="M12 22h18v6c0 5-3 8-9 8s-9-3-9-8zM34 22h18v6c0 5-3 8-9 8s-9-3-9-8z"/><path d="M30 24h4" stroke="#0f172a" stroke-width="3"/><path d="M24 44c5 4 12 4 17-1" fill="none" stroke="#422006" stroke-width="3.500" stroke-linecap="round"/>';
  // Places on the web (for the social media rotator) and a few more objects.
  A.globe = '<circle cx="32" cy="32" r="27" fill="url(#G_blue)"/><g fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="2.500"><ellipse cx="32" cy="32" rx="11" ry="27"/><path d="M5 32h54M9 19h46M9 45h46"/></g>';
  A.camera = '<rect x="6" y="6" width="52" height="52" rx="15" fill="url(#G_pink)"/><circle cx="32" cy="32" r="12" fill="none" stroke="#fff" stroke-width="5"/><circle cx="46" cy="18" r="3.500" fill="#fff"/>';
  A.play = '<rect x="4" y="12" width="56" height="40" rx="12" fill="url(#G_red)"/><path fill="#fff" d="M26 22l16 10-16 10z"/>';
  A.plane = '<path fill="url(#G_cyan)" d="M4 30L60 6 48 56 32 40z"/><path fill="#0e7490" fill-opacity=".55" d="M32 40l-6 14-4-18L60 6z"/>';
  A.phone = '<path fill="url(#G_green)" d="M32 5a27 27 0 00-23 41L5 59l13-4A27 27 0 1032 5z"/><path fill="#fff" d="M24 19c-2 0-4 2-4 5 0 9 9 19 19 21 3 0 5-2 5-4l-6-4-3 3c-4-2-7-5-9-9l3-3z"/>';
  A.cross = '<rect x="6" y="6" width="52" height="52" rx="14" fill="url(#G_dark)"/><path d="M21 20l22 24M43 20L21 44" stroke="#fff" stroke-width="6" stroke-linecap="round"/>';
  A.tile_f = '<rect x="6" y="6" width="52" height="52" rx="14" fill="url(#G_blue)"/><path fill="#fff" d="M35 54V36h7l1-8h-8v-5c0-3 1-4 4-4h4v-7c-10-2-17 1-17 10v6h-6v8h6v18z"/>';
  A.tile_k = '<rect x="6" y="6" width="52" height="52" rx="14" fill="url(#G_green)"/><path fill="#052e16" d="M19 16h9v11l9-11h11L36 31l13 17H38l-10-13v13h-9z"/>';
  A.tile_ghost = '<rect x="6" y="6" width="52" height="52" rx="14" fill="url(#G_gold)"/><path fill="#fff" d="M32 15c8 0 13 6 13 14v19l-5-4-4 4-4-4-4 4-4-4-5 4V29c0-8 5-14 13-14z"/><circle cx="27" cy="29" r="2.500" fill="#0f172a"/><circle cx="37" cy="29" r="2.500" fill="#0f172a"/>';
  A.live = '<path fill="url(#G_purple)" d="M10 8h44a4 4 0 014 4v28a4 4 0 01-4 4H34L22 56V44H10a4 4 0 01-4-4V12a4 4 0 014-4z"/><path d="M26 18v14M40 18v14" stroke="#fff" stroke-width="5" stroke-linecap="round"/>';
  A.clock = '<circle cx="32" cy="34" r="25" fill="url(#G_cyan)"/><circle cx="32" cy="34" r="18" fill="#fff" opacity=".92"/><path d="M32 22v12l8 6" fill="none" stroke="#0f172a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><rect x="27" y="3" width="10" height="7" rx="2" fill="url(#G_dark)"/>';
  A.parachute = '<path fill="url(#G_red)" d="M4 30C4 14 17 4 32 4s28 10 28 26c-5-5-9-5-14 0-5-5-9-5-14 0-5-5-9-5-14 0-5-5-9-5-14 0z"/><path d="M4 30l24 24M60 30L36 54M18 30l11 23M46 30L35 53" stroke="#e2e8f0" stroke-width="1.800" fill="none"/><circle cx="32" cy="54" r="8" fill="url(#G_gold)"/>';
  A.megaphone = '<path fill="url(#G_orange)" d="M8 24h12l26-14v44L20 40H8z"/><rect x="14" y="40" width="9" height="16" rx="3" fill="url(#G_brown)"/><path d="M52 22c5 5 5 15 0 20" fill="none" stroke="url(#G_gold)" stroke-width="5" stroke-linecap="round"/>';
  A.bars = '<rect x="6" y="34" width="13" height="24" rx="4" fill="url(#G_cyan)"/><rect x="25" y="8" width="13" height="50" rx="4" fill="url(#G_purple)"/><rect x="44" y="22" width="13" height="36" rx="4" fill="url(#G_pink)"/>';
  A.levelup = '<circle cx="32" cy="32" r="27" fill="url(#G_purple)"/><path fill="#fff" d="M32 12l15 17h-9v21H26V29h-9z"/>';
  A.check = '<circle cx="32" cy="32" r="27" fill="url(#G_green)"/><path d="M19 33l9 9 17-19" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>';

  let serial = 0;
  function markup(inner, size, extra) {
    // Each drawing gets its own gradient ids, so many can share one page.
    const tag = "g" + (serial++) + "_";
    const used = Array.from(new Set((inner.match(/G_([a-z]+)/g) || []).map(function (m) { return m.slice(2); })));
    const defs = used.map(function (name) {
      const stops = GRADIENTS[name] || GRADIENTS.white;
      return '<linearGradient id="' + tag + name + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + stops[0] + '"/><stop offset="1" stop-color="' + stops[1] + '"/></linearGradient>';
    }).join("");
    const px = size || 64;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="' + px + '" height="' + px + '"' + (extra || "") + '><defs>' + defs + '</defs>' +
      inner.replace(/G_/g, tag) + '</svg>';
  }
  const images = new Map();
  // How a drawing holds itself when it moves (see the note at the top).
  const SIDEWAYS = ["car", "train", "bike", "yacht", "whale", "fish", "swan", "unicorn", "megaphone"];
  const HEADINGS = { rocket: -90, comet: 44, plane: -30, jet: 0 };       // degrees, clockwise from pointing right
  const TUMBLES = ["star", "sparkle", "coin", "bone", "paw", "petal", "blossom", "leaf", "daisy", "snowflake", "soccer", "basketball", "doughnut", "candy",
    "bubble", "orb", "gem", "ring", "wheel", "puff", "feather", "banknote", "pizza", "planet", "sun", "globe", "leaf2"];
  const ART = {
    names: Object.keys(A),
    /** What stands in the circle of a viewer without a picture: the first letter or digit of the name, whatever signs stand
        before it, or its first sign if it has none. Taken as a whole character, never half of one. */
    letter(name) {
      const signs = Array.from(String(name || "").normalize("NFKC").replace(/[\p{Cf}\p{Mn}\s]/gu, ""));
      return (signs.find(function (sign) { return /[\p{L}\p{N}]/u.test(sign); }) || signs[0] || "?").toUpperCase();
    },
    /** A side view that looks to the right: mirror it when it travels to the left. */
    sideways(name) { return SIDEWAYS.includes(name); },
    /** Where a pointed drawing points, in degrees clockwise from pointing right; null if it points nowhere. */
    heading(name) { return Object.prototype.hasOwnProperty.call(HEADINGS, name) ? HEADINGS[name] : null; },
    /** May this drawing spin while it flies? Things with an up and a down may not. */
    tumbles(name) { return TUMBLES.includes(name); },
    has(name) { return Object.prototype.hasOwnProperty.call(A, name); },
    /** SVG markup of a drawing. Unknown names give the gift box. */
    svg(name, size) { return markup(A[name] || A.giftbox, size, ' aria-hidden="true" focusable="false"'); },
    /** An inline element holding the drawing, ready to append. */
    el(name, size, className) {
      const span = document.createElement("span");
      span.className = "tn-art" + (className ? " " + className : "");
      span.innerHTML = ART.svg(name, size);
      return span;
    },
    /** The drawing as an Image, for canvas effects. Loaded once and reused. */
    image(name) {
      const key = ART.has(name) ? name : "giftbox";
      if (!images.has(key)) {
        const img = new Image();
        img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markup(A[key], 128));
        images.set(key, img);
      }
      return images.get(key);
    },
    /** A medal for a rank: 1 gold, 2 silver, 3 bronze, with the number on it. */
    medal(rank, size) {
      const metal = rank === 1 ? "gold" : rank === 2 ? "gray" : "brown";
      const ink = rank === 1 ? "#92400e" : rank === 2 ? "#334155" : "#fff7ed";
      const inner = '<path fill="url(#G_blue)" d="M18 2h12l6 22H26zM46 2H34l-6 22h10z"/><circle cx="32" cy="40" r="20" fill="url(#G_' + metal + ')"/>' +
        '<circle cx="32" cy="40" r="14" fill="none" stroke="' + ink + '" stroke-opacity=".35" stroke-width="2.500"/>' +
        '<text x="32" y="47" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="900" font-size="20" fill="' + ink + '">' + rank + '</text>';
      return markup(inner, size, ' aria-hidden="true" focusable="false"');
    },
  };
  window.ART = ART;
})();
