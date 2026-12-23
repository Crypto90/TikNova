/* Light that costs less. A room with a dozen lamps and two big windows would have every dot of the picture ask each of them, however far away it is; on a small graphics card
   that is most of the work of a picture. Here a dot asks only the lamps that reach it, and the light of a window comes from a short rule instead of a long one: it differs from
   the exact one by a few hundredths, nobody can see where. What gleams (a polished floor, glass, varnish) still mirrors the window exactly.

   HOME.thrift(THREE)      once, before anything is drawn */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {};
  HOME.thrift = function (THREE) {
    const chunk = THREE.ShaderChunk; if (!chunk || chunk.thrifty) return; chunk.thrifty = "";
    const swap = function (name, from, to) { const text = chunk[name]; if (typeof text !== "string" || text.indexOf(from) < 0) { console.warn("[TikNova] the light stays as three.js has it:", name); return; } chunk[name] = text.split(from).join(to); };
    const ask = "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );";
    swap("lights_fragment_begin", ask, "if ( directLight.color.r + directLight.color.g + directLight.color.b > 0.0008 ) { " + ask + " }");
    swap("lights_physical_pars_fragment", "vec3 lightColor = rectAreaLight.color;", `vec3 lightColor = rectAreaLight.color;
		if ( lightColor.r + lightColor.g + lightColor.b < 0.0008 ) return;
		{
			vec3 face = cross( halfHeight, halfWidth ), way = lightPos - position; float half_ = length( face ), area = 4.0 * half_;
			way += halfWidth * 0.5 * clamp( - dot( way, halfWidth ) / dot( halfWidth, halfWidth ), - 1.0, 1.0 ) + halfHeight * 0.5 * clamp( - dot( way, halfHeight ) / dot( halfHeight, halfHeight ), - 1.0, 1.0 );      // to the middle between the nearest place of the window and its centre
			float far2 = dot( way, way ), share = area / ( PI * far2 + area ), soft = sqrt( share ) * 0.35; vec3 to = way * inversesqrt( far2 );
			reflectedLight.directDiffuse += lightColor * material.diffuseContribution * ( 0.86 * share * max( 0.0, - dot( to, face ) / half_ ) * max( 0.0, ( dot( normal, to ) + soft ) / ( 1.0 + soft ) ) );
		}
		#ifndef USE_CLEARCOAT
		if ( material.roughness > 0.5 ) return;
		#endif`);
    swap("lights_physical_pars_fragment", "reflectedLight.directSpecular += lightColor * fresnel * LTC_Evaluate( normal, viewDir, position, mInv, rectCoords );", "reflectedLight.directSpecular += lightColor * fresnel * LTC_Evaluate( normal, viewDir, position, mInv, rectCoords ) * smoothstep( 0.5, 0.4, roughness );");
    swap("lights_physical_pars_fragment", "reflectedLight.directDiffuse += lightColor * material.diffuseContribution * LTC_Evaluate( normal, viewDir, position, mat3( 1.0 ), rectCoords );", "");
  };
})();
