// Copies the browser libraries the app ships with from node_modules into
// static/vendor, so the app never needs a CDN at run time.
import { cpSync, mkdirSync } from "node:fs";

const copies = [
  ["node_modules/matter-js/build/matter.min.js", "static/vendor/matter.min.js"],
  ["node_modules/three/build/three.module.js", "static/vendor/three/three.module.js"],      // the 3D games; the module loads three.core.js from beside it
  ["node_modules/three/build/three.core.js", "static/vendor/three/three.core.js"],
  ["node_modules/three/LICENSE", "static/vendor/three/LICENSE"],
  ["node_modules/cannon-es/dist/cannon-es.js", "static/vendor/cannon-es/cannon-es.js"],      // the 3D games' physics: things that roll, slide and fall
  ["node_modules/cannon-es/LICENSE", "static/vendor/cannon-es/LICENSE"],
  // The loader for the models of the 3D games (static/models), and what the fine picture adds: a floor that mirrors, glow around what shines, a sky from a photograph, and the light of a window.
  ...["loaders/GLTFLoader.js", "utils/BufferGeometryUtils.js", "utils/SkeletonUtils.js", "objects/Reflector.js", "postprocessing/EffectComposer.js", "postprocessing/RenderPass.js", "postprocessing/UnrealBloomPass.js", "postprocessing/OutputPass.js", "postprocessing/ShaderPass.js",
      "postprocessing/Pass.js", "postprocessing/MaskPass.js", "shaders/CopyShader.js", "shaders/LuminosityHighPassShader.js", "shaders/OutputShader.js",
      "loaders/HDRLoader.js", "lights/RectAreaLightUniformsLib.js", "lights/RectAreaLightTexturesLib.js"]
    .map((file) => ["node_modules/three/examples/jsm/" + file, "static/vendor/three/addons/" + file]),
  ["node_modules/@fortawesome/fontawesome-free/css/all.min.css", "static/vendor/fontawesome/css/all.min.css"],
  ["node_modules/@fortawesome/fontawesome-free/webfonts", "static/vendor/fontawesome/webfonts"],
];
for (const [from, to] of copies) {
  mkdirSync(to.substring(0, to.lastIndexOf("/")), { recursive: true });
  cpSync(from, to, { recursive: true });
  console.log("copied", to);
}
