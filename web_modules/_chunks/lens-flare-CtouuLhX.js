import { C as textureSamplerDeclaration, c as createBindingAllocator, n as fullscreenVertex, r as postProcessingStruct, u as formatShader } from "./common-CWeAUxzR.js";
import { r as TWO_PI } from "./math-D8ja8MXZ.js";
import { t as luma_default } from "./luma-B_pZesps.js";
import { t as threshold_default } from "./threshold-scKSURO5.js";

/**
* Parameters, the optical centre remappings and the spectral sweep every family
* samples through.
*
* `LensFlareParams`:
*
* - `center`: optical centre in UV: the projection's principal point, not the
*   middle of the viewport. An off-centre or sheared frustum moves the axis
*   every family is mirrored through, and a flare drawn about the wrong one
*   drifts against the image it came from.
* - `aspect`: multiplies a UV delta into square screen space, `(width / height,
*   1)`.
* - `clamp`: ceiling on the bright pass, applied before the threshold. Every
*   family spreads a source's energy over an area, so what is left at a given
*   distance is the source's value times a falloff. Display white is a fixed
*   number, so the distance at which a flare stops being visible grows with the
*   source, and an unbounded HDR value draws a spike across the frame. Unity's
*   bloom carries the same control for the same reason.
* - `ghostIntensity`, `ghostReversedIntensity`, `ghostWarpedIntensity`: ghosts on
*   the far side of the axis, on the near side, and wrapped around it.
* - `streakAngleStep`: angle between neighbouring streak axes.
* - `streakInset`: half a texel of the streak atlas, in band-local units.
* - `streakStride`: tap spacing of this streak iteration, in atlas texels.
*
* Requires `math.TWO_PI`.
*
* @type {string}
* @alias module:shaders.lensFlare.common
*/
const common = `
struct LensFlareParams {
  center: vec2f,
  aspect: vec2f,

  tint: vec3f,
  clamp: f32,

  ghostIntensity: f32,
  ghostReversedIntensity: f32,
  ghostWarpedIntensity: f32,
  ghostStart: f32,

  ghostSpacing: f32,
  ghostDimmer: f32,
  chromaticAberration: f32,
  haloIntensity: f32,

  haloRadius: f32,
  vignette: f32,
  threshold: f32,

  softKnee: f32,
  streakIntensity: f32,
  streakThreshold: f32,
  streakAngleStep: f32,

  streakRotation: f32,
  streakInset: f32,
  streakStride: f32,
}

override LENS_FLARE_CHROMATIC_SAMPLES: i32 = 4;

override USE_LENS_FLARE_CHROMATIC_ABERRATION: bool = true;


fn lensFlareScaleUV(uv: vec2f, center: vec2f, scale: f32) -> vec2f {
  return center + (uv - center) / scale;
}


fn lensFlareWarpUV(uv: vec2f, params: LensFlareParams, scale: f32) -> vec2f {
  let d = (uv - params.center) * params.aspect * scale;

  return vec2f(
    0.5 + atan2(d.y, d.x) / TWO_PI,
    saturate(length(d) / length(params.aspect * 0.5))
  );
}


fn lensFlareWarpSeam(uv: vec2f, params: LensFlareParams) -> f32 {
  let d = (uv - params.center) * params.aspect;
  let u = 0.5 + atan2(d.y, d.x) / TWO_PI;

  return smoothstep(0.0, 0.1, min(u, 1.0 - u));
}


fn lensFlareDispersion(uv: vec2f, params: LensFlareParams) -> vec2f {
  let d = (uv - params.center) * 2.0;

  return -d * dot(d, d) * params.chromaticAberration;
}


fn lensFlareSpectrum(t: f32) -> vec3f {
  let x = saturate(t) * 3.0;

  return vec3f(
    max(0.0, 1.0 - abs(x - 2.5)),
    max(0.0, 1.0 - abs(x - 1.5)),
    max(0.0, 1.0 - abs(x - 0.5))
  );
}


fn lensFlareSample(
  tex: texture_2d<f32>,
  texSampler: sampler,
  uv: vec2f,
  sweep: vec2f,
  lod: f32
) -> vec3f {
  if (!USE_LENS_FLARE_CHROMATIC_ABERRATION) {
    return textureSampleLevel(tex, texSampler, uv, lod).rgb;
  }

  var sum = vec3f(0.0);
  var weight = vec3f(0.0);
  var coord = uv;

  for (var i = 0; i < LENS_FLARE_CHROMATIC_SAMPLES; i++) {
    let lobe = lensFlareSpectrum((f32(i) + 0.5) / f32(LENS_FLARE_CHROMATIC_SAMPLES));
    sum += textureSampleLevel(tex, texSampler, coord, lod).rgb * lobe;
    weight += lobe;
    coord += sweep;
  }

  return sum / max(weight, vec3f(1e-5));
}


fn lensFlareVignette(uv: vec2f, params: LensFlareParams) -> f32 {
  let d = length((uv - params.center) * params.aspect) / length(params.aspect * 0.5);

  return mix(1.0, saturate(d * d), params.vignette);
}

`;
/**
* Ghosts: the aperture imaged by pairs of internal reflections, scaled about
* the optical centre.
*
* `lensFlareGhosts` sums every ghost of one family.
*
* Scales grow as (i + start)^spacing rather than linearly. Ghost positions are
* set by which pair of surfaces reflected, so they crowd near the axis and
* spread towards the frame edge; an even march puts them at intervals no lens
* produces, which is what makes a flare read as a row of stickers.
*
* `side` is +1 for ghosts on the source's own side of the axis and -1 for the
* far side. Both exist — the sign follows the number of reflections — and they
* carry separate intensities because only the count, not the optics, differs.
*
* Requires `common`.
*
* @type {string}
* @alias module:shaders.lensFlare.ghosts
*/
const ghosts = `
override LENS_FLARE_GHOSTS: i32 = 4;

fn lensFlareGhosts(
  tex: texture_2d<f32>,
  texSampler: sampler,
  uv: vec2f,
  params: LensFlareParams,
  side: f32,
  warped: bool
) -> vec3f {
  let sweep = lensFlareDispersion(uv, params) / f32(LENS_FLARE_CHROMATIC_SAMPLES);

  var sum = vec3f(0.0);
  var dimmer = 1.0;

  for (var i = 0; i < LENS_FLARE_GHOSTS; i++) {
    let scale = pow(f32(i) + params.ghostStart, params.ghostSpacing);
    // Both arms are arithmetic on values already in registers, so selecting
    // costs less than branching on a value uniform across the draw.
    let coord = select(
      lensFlareScaleUV(uv, params.center, side * scale),
      lensFlareWarpUV(uv, params, 1.0 / scale),
      warped
    );

    sum += lensFlareSample(tex, texSampler, coord, side * sweep, 0.0) * dimmer;
    dimmer *= params.ghostDimmer;
  }

  return sum;
}
`;
/**
* Halo: everything at a fixed distance from the optical axis, brought to the
* same radius.
*
* The offset is radial and constant in length, so a bright point at radius r
* lands on the whole circle of radius r - haloRadius. The ring is the sampling
* geometry rather than a shape drawn over the image, which is why it tracks a
* source that moves instead of sitting where it was authored.
*
* Its dispersion is the strongest of the three families because the sweep is
* radial too and so runs along the ring's own gradient — a real halo is
* rainbow-edged for the same reason.
*
* Requires `common`.
*
* @type {string}
* @alias module:shaders.lensFlare.halo
*/
const halo = `
fn lensFlareHalo(
  tex: texture_2d<f32>,
  texSampler: sampler,
  uv: vec2f,
  params: LensFlareParams
) -> vec3f {
  let d = (uv - params.center) * params.aspect;
  let distance = length(d);
  if (distance < 1e-4) { return vec3f(0.0); }

  let coord = uv - (d / distance) * params.haloRadius / params.aspect;
  let sweep = lensFlareDispersion(uv, params) / f32(LENS_FLARE_CHROMATIC_SAMPLES);

  // Inside the radius the offset reaches past the axis and folds the image back
  // through itself, so the ring is faded in over its own width instead.
  return lensFlareSample(tex, texSampler, coord, sweep, 0.0)
    * smoothstep(0.0, params.haloRadius, distance);
}
`;
/**
* Streaks: the diaphragm's diffraction spikes, as one directional blur chain
* per spike axis. Requires `common`.
*
* Every direction lives in one texture, as a horizontal band. The chains have
* to stay separate — blurring a spike along another spike's axis thickens it
* into a blob rather than crossing it — but they are the same filter with a
* different vector, so banding them keeps the chain at one pass per iteration
* whatever the blade count, instead of one per iteration per direction.
*
* @type {string}
* @alias module:shaders.lensFlare.streak
*/
const streak = `
override LENS_FLARE_STREAK_DIRECTIONS: i32 = 1;


fn lensFlareStreakBand(v: f32) -> f32 {
  return min(
    floor(saturate(v) * f32(LENS_FLARE_STREAK_DIRECTIONS)),
    f32(LENS_FLARE_STREAK_DIRECTIONS) - 1.0
  );
}


fn lensFlareStreakLocal(uv: vec2f, band: f32) -> vec2f {
  return vec2f(uv.x, uv.y * f32(LENS_FLARE_STREAK_DIRECTIONS) - band);
}


fn lensFlareStreakAtlasUV(local: vec2f, band: f32, inset: f32) -> vec2f {
  return vec2f(
    saturate(local.x),
    (band + clamp(local.y, inset, 1.0 - inset)) / f32(LENS_FLARE_STREAK_DIRECTIONS)
  );
}


fn lensFlareStreakDirection(band: f32, params: LensFlareParams) -> vec2f {
  let angle = params.streakRotation + band * params.streakAngleStep;

  return vec2f(cos(angle), sin(angle));
}


fn lensFlareStreakBlur(
  tex: texture_2d<f32>,
  texSampler: sampler,
  local: vec2f,
  band: f32,
  stride: vec2f,
  inset: f32
) -> vec3f {
  var sum = vec3f(0.0);

  for (var i = 0; i < 6; i++) {
    let offset = f32(i) - 2.5;
    // Linear in the distance and reaching zero one stride past the last tap, so
    // the chain converges on a Gaussian instead of ringing the way a box does.
    let weight = 3.5 - abs(offset);

    sum += textureSampleLevel(
      tex,
      texSampler,
      lensFlareStreakAtlasUV(local + stride * offset, band, inset),
      0.0
    ).rgb * weight;
  }

  return sum / 12.0;
}


fn lensFlareStreakSample(
  tex: texture_2d<f32>,
  texSampler: sampler,
  local: vec2f,
  band: f32,
  sweep: vec2f,
  inset: f32
) -> vec3f {
  return vec3f(
    textureSampleLevel(tex, texSampler, lensFlareStreakAtlasUV(local - sweep, band, inset), 0.0).r,
    textureSampleLevel(tex, texSampler, lensFlareStreakAtlasUV(local - sweep * 0.5, band, inset), 0.0).g,
    textureSampleLevel(tex, texSampler, lensFlareStreakAtlasUV(local, band, inset), 0.0).b
  );
}

`;

/**
* The passes the `lensFlare` chunk describes: a bright pass, a streak seed, one
* pass per streak iteration, and the composite that sums the three families.
* The blur between the bright pass and the composite reuses bloom's pyramid
* filters and so has no shader here.
*
* Plumbing only — coordinates, loop bounds, attachments. What the numbers mean
* lives in the chunk.
*
* Sources
*
* - John Chapman, "Pseudo Lens Flare" (2013).
*   https://john-chapman.github.io/2017/11/05/pseudo-lens-flare.html The ghost
*   and halo formulation: resample one bright pass through the optical centre
*   instead of drawing sprites at a projected light position.
* - Unity, "Screen Space Lens Flare" (HDRP/URP 14+).
*   https://github.com/Unity-Technologies/Graphics/blob/master/Packages/com.unity.render-pipelines.core/Runtime/PostProcessing/Shaders/LensFlareScreenSpaceCommon.hlsl
*   Chapman plus the polar family, the spectral sweep and the streak chain, and
*   the arrangement this follows. Pass order is in
*   HDRenderPipeline.PostProcess.cs.
* - Froyok (Lena Piquet), "Custom Lens-Flare in UE4" (2021).
*   https://www.froyok.fr/blog/2021-09-ue4-custom-lens-flare/ Where the blur
*   between the threshold and the ghost pass comes from, and the reason it is a
*   dual filter rather than one wide kernel.
* - Masaki Kawase, "Frame Buffer Postprocessing Effects in DOUBLE-S.T.E.A.L", GDC
*   2003. http://www.daionet.gr.jp/~masa/archives/GDC2003_DSTEAL.ppt The streak
*   filter: a few taps per pass with a stride that grows geometrically, so
*   reach costs log passes.
* - Jorge Jimenez, "Next Generation Post Processing in Call of Duty: Advanced
*   Warfare", SIGGRAPH 2014.
*   http://www.iryoku.com/next-generation-post-processing-in-call-of-duty-advanced-warfare
*   The downsample/upsample pair the blur reuses from bloom.
*
* Physically-based tier, read but deliberately not implemented: both trace rays
* through an actual lens prescription and need a light list as well as the
* optics, so neither is a post-process.
*
* - Hullin et al., "Physically-Based Real-Time Lens Flare Rendering", SIGGRAPH
*   2011. doi:10.1145/2010324.1964936
* - Lee and Eisemann, "Practical Real-Time Lens-Flare Rendering", EGSR 2013.
*   doi:10.1111/cgf.12145
*/
const params = (alloc) => `@group(0) @binding(${alloc.next()}) var<uniform> uLensFlare: LensFlareParams;`;
/**
* Bright pass: what the flare families resample.
*
* Its own threshold rather than bloom's, because the two want different cutoffs
* — bloom glares off anything above the display's white, a flare only off a
* source bright enough to reflect between lens elements — and because an effect
* that reads another effect's buffer stops working when that one is switched
* off. `source: "bloom"` is the opt-out for a scene that would rather spend
* nothing here.
*
* Exposure-aware like bloom's: the threshold is a number about the image, so it
* has to be applied where the image is, not to the scene radiance behind it.
* The ceiling goes on here for the same reason, and before the threshold so the
* knee sees the value the families will actually spread.
*
* The reduction to a quarter has to be filtered rather than sampled — Froyok's
* threshold pass spends thirteen taps on it and says why: filtering is what
* stabilises the aliasing. Everything downstream magnifies this pass, so an
* unread pixel here is a visible one there.
*/
const lensFlareBrightShader = () => {
	const alloc = createBindingAllocator(1);
	return formatShader(`
${postProcessingStruct}
${TWO_PI}
${common}

${params(alloc)}
${textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uTexture")}

${luma_default}
${threshold_default}

${fullscreenVertex({ corners: true })}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  // Four bilinear taps, one source texel either side of a centre that lands on
  // the block boundary, which works out to a uniform average of all sixteen
  // full-resolution texels behind this one.
  //
  // The single centre tap this replaces reached four of those sixteen — the
  // middle 2x2 — so a highlight crossing the ring that was never read dropped
  // out of the flare and came back. Only visible because temporal antialiasing
  // shifts the raster sub-pixel every frame, which moves a highlight across
  // that ring at frame rate rather than at the speed of the camera.
  //
  // No firefly reweighting on top: the ceiling below bounds a single hot pixel
  // to a sixteenth of itself here, which is what the weighting would be for.
  var color = (
    textureSample(uTexture, uTextureSampler, input.texCoord0LeftUp) +
    textureSample(uTexture, uTextureSampler, input.texCoord0RightUp) +
    textureSample(uTexture, uTextureSampler, input.texCoord0LeftDown) +
    textureSample(uTexture, uTextureSampler, input.texCoord0RightDown)
  ) * 0.25;

  color = vec4f(
    min(color.rgb, vec3f(uLensFlare.clamp)),
    color.a
  );

  return threshold(color, luma(color.rgb), uLensFlare.threshold, uLensFlare.softKnee);
}
`);
};
/**
* Streak seed: the bright pass, thresholded again, copied into every band.
*
* Its own pass rather than folded into the first blur iteration because the
* second threshold has to run per texel: thresholding a blurred image keeps
* whatever the blur pulled above the cutoff, which is the opposite of
* localising the spikes onto the few sources bright enough to diffract.
*/
const lensFlareStreakSeedShader = () => {
	const alloc = createBindingAllocator(1);
	return formatShader(`
${postProcessingStruct}
${TWO_PI}
${common}
${streak}

${params(alloc)}
${textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uTexture")}

${fullscreenVertex()}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  let band = lensFlareStreakBand(input.texCoord0.y);
  let local = lensFlareStreakLocal(input.texCoord0, band);

  // Clamped again rather than trusting the bright pass, which a bloom source
  // replaces with a texture that never saw the ceiling. A spike's visible length
  // is where its falloff still clears display white, so it grows with the
  // source's brightness without one.
  let color = min(
    textureSampleLevel(uTexture, uTextureSampler, saturate(local), 0.0).rgb,
    vec3f(uLensFlare.clamp)
  );

  // Scored on the largest channel rather than on luma: a spike is a diffraction
  // artifact of the source's peak, and a saturated red light diffracts as
  // readily as a white one of the same peak.
  let brightness = max(color.r, max(color.g, color.b));
  let keep = max(brightness - uLensFlare.streakThreshold, 0.0) / max(brightness, 1e-4);

  return vec4f(color * keep, 1.0);
}
`);
};
/** One iteration of every streak chain, each in its own band of the atlas. */
const lensFlareStreakShader = () => {
	const alloc = createBindingAllocator(1);
	return formatShader(`
${postProcessingStruct}
${TWO_PI}
${common}
${streak}

${params(alloc)}
${textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uTexture")}

${fullscreenVertex()}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  let band = lensFlareStreakBand(input.texCoord0.y);
  let local = lensFlareStreakLocal(input.texCoord0, band);

  // Band-local texels: one band spans the whole image, so its vertical texel is
  // the atlas' scaled by the band count. Both axes are then the same distance
  // on screen, which is what lets a direction be a plain unit vector.
  let texel = vec2f(
    uPostProcessing.texelSize.x,
    uPostProcessing.texelSize.y * f32(LENS_FLARE_STREAK_DIRECTIONS)
  );
  let stride = lensFlareStreakDirection(band, uLensFlare) * uLensFlare.streakStride * texel;

  return vec4f(
    lensFlareStreakBlur(uTexture, uTextureSampler, local, band, stride, uLensFlare.streakInset),
    1.0
  );
}
`);
};
/**
* The composite: the three families summed, at the bright pass' resolution.
*
* Left scene-referred and handed to `combine` as one more additive term
* alongside bloom, rather than chained into the colour: a flare is light that
* reached the sensor, so it belongs above the tone map's input and not on top
* of its output.
*/
const lensFlareMainShader = (defines = /* @__PURE__ */ new Set()) => {
	const useGhosts = defines.has("USE_LENS_FLARE_GHOSTS");
	const useReversed = defines.has("USE_LENS_FLARE_REVERSED");
	const useWarped = defines.has("USE_LENS_FLARE_WARPED");
	const useHalo = defines.has("USE_LENS_FLARE_HALO");
	const useStreaks = defines.has("USE_LENS_FLARE_STREAKS");
	const alloc = createBindingAllocator(1);
	let ghostsBlock = "";
	if (useGhosts || useReversed || useWarped) ghostsBlock = `// Ghosts and the halo converge on the optical axis; the streaks belong on
  // top of the source, so they are added after this.
  var ghosts = vec3f(0.0);
  ${useGhosts ? `ghosts += lensFlareGhosts(uTexture, uTextureSampler, uv, uLensFlare, -1.0, false) * uLensFlare.ghostIntensity;` : ""}
  ${useReversed ? `ghosts += lensFlareGhosts(uTexture, uTextureSampler, uv, uLensFlare, 1.0, false) * uLensFlare.ghostReversedIntensity;` : ""}
  ${useWarped ? `ghosts += lensFlareGhosts(uTexture, uTextureSampler, uv, uLensFlare, -1.0, true)
    * uLensFlare.ghostWarpedIntensity
    * lensFlareWarpSeam(uv, uLensFlare);` : ""}
  color += ghosts;`;
	return formatShader(`
${postProcessingStruct}
${TWO_PI}
${common}
${useGhosts || useReversed || useWarped ? ghosts : ""}
${useHalo ? halo : ""}
${useStreaks ? streak : ""}

${params(alloc)}
${textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uTexture")}
${useStreaks ? textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uStreakTexture") : ""}

${fullscreenVertex()}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  let uv = input.texCoord0;

  var color = vec3f(0.0);

  ${ghostsBlock}
  ${useHalo ? `color += lensFlareHalo(uTexture, uTextureSampler, uv, uLensFlare) * uLensFlare.haloIntensity;` : ""}

  color *= lensFlareVignette(uv, uLensFlare);

  ${useStreaks ? `// Every band is the same image blurred along a different spike axis, so the
  // spikes cross where they overlap instead of one filter smearing another's.
  let sweep = lensFlareDispersion(uv, uLensFlare);
  var streaks = vec3f(0.0);
  for (var band = 0; band < LENS_FLARE_STREAK_DIRECTIONS; band++) {
    streaks += lensFlareStreakSample(
      uStreakTexture,
      uStreakTextureSampler,
      uv,
      f32(band),
      sweep,
      uLensFlare.streakInset
    );
  }
  color += streaks * uLensFlare.streakIntensity;` : ""}

  return vec4f(color * uLensFlare.tint, 1.0);
}
`);
};

export { lensFlareStreakShader as i, lensFlareMainShader as n, lensFlareStreakSeedShader as r, lensFlareBrightShader as t };