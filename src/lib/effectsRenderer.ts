import type { VideoEffectId } from "../types";

/** How strong each active effect is: 0 to 1, or -1 to 1 for the basic adjustments. Effects left out are off. */
export type EffectAmounts = Partial<Record<VideoEffectId, number>>;

const VERTEX = `#version 300 es
out vec2 v;
void main() {
  v = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(v * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMMON = `#version 300 es
precision highp float;
in vec2 v;
out vec4 result;
uniform vec2 size;   // Output size in pixels.
uniform float unit;  // Pixels per 1/1080 of the frame's shorter side, so looks don't depend on resolution.
uniform float time;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float luma(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
`;

/** Moves the picture around: framing, lens shapes, displacement, and blur along a direction. */
const GEOMETRY = `${COMMON}
uniform sampler2D source;
uniform float mirror, flip_vertical, zoom, camera_shake, fisheye, ripple, wave_distortion;
uniform float glitch, vhs, crt_scanlines, chromatic_aberration, motion_blur;
void main() {
  vec2 p = v;
  float aspect = size.x / size.y;
  float shine = 0., visible = 1.;
  vec2 split = vec2(0);

  if (crt_scanlines > 0.) {
    // Curved glass with rounded corners.
    vec2 c = p * 2. - 1.;
    c *= 1. + c.yx * c.yx * vec2(.045, .06) * crt_scanlines;
    vec2 edge = smoothstep(vec2(1), vec2(1) - 6. * unit / size, abs(c));
    vec2 corner = max(abs(c) - vec2(1. - .07 / max(aspect, 1.), 1. - .07 * min(aspect, 1.)), 0.) * vec2(max(aspect, 1.), 1. / min(aspect, 1.));
    visible = edge.x * edge.y * (1. - smoothstep(.066, .074, length(corner)));
    p = c * .5 + .5;
  }
  if (fisheye > 0.) {
    // A real barrel lens: the centre bulges and the corners stay put, so no edge is smeared.
    vec2 d = (p - .5) * vec2(aspect, 1);
    float far = length(vec2(aspect, 1)) * .5, r = length(d) / far, angle = fisheye * 1.25;
    p = .5 + d * (tan(r * angle) / tan(angle) / max(r, 1e-4)) / vec2(aspect, 1);
  }
  if (camera_shake > 0.) {
    // Slow drift with small tremors, like a camera held by hand.
    vec2 drift = vec2(
      sin(time * 2.1) * .5 + sin(time * 4.7 + 1.3) * .3 + sin(time * 11.3 + .4) * .12,
      sin(time * 1.7 + 2.) * .5 + sin(time * 5.3 + .6) * .3 + sin(time * 12.7 + 2.2) * .12);
    float turn = (sin(time * 1.3 + .8) * .6 + sin(time * 3.9) * .4) * .022 * camera_shake;
    vec2 d = (p - .5) * vec2(aspect, 1) / (1. + .085 * camera_shake);
    d = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * d;
    p = .5 + d / vec2(aspect, 1) + drift * .022 * camera_shake;
  }
  if (zoom > 0.) p = .5 + (p - .5) / (1. + .4 * zoom);
  if (wave_distortion > 0.) {
    p = .5 + (p - .5) * (1. - .06 * wave_distortion);
    p.x += (sin(p.y * 9. + time * 2.2) * .02 + sin(p.y * 19. - time * 1.4) * .006) * wave_distortion;
    p.y += sin(p.x * 7. + time * 1.7) * .009 * wave_distortion;
  }
  if (ripple > 0.) {
    // Rings of water spreading from the centre, with light on each crest.
    vec2 d = (p - .5) * vec2(aspect, 1) / min(aspect, 1.);
    float r = length(d), phase = r * 42. - time * 6.;
    vec2 safe = smoothstep(vec2(0), vec2(.06), p) * smoothstep(vec2(0), vec2(.06), 1. - p);
    float strength = ripple * smoothstep(0., .08, r) * exp(-r * 1.1) * safe.x * safe.y;
    p += d / max(r, 1e-4) * sin(phase) * .018 * strength;
    shine = cos(phase) * .13 * strength;
  }
  if (vhs > 0.) {
    // Unsteady tape: wavering lines, a rolling tracking fault, and the skewed strip at the bottom.
    float frame = floor(time * 24.), line = floor(p.y * 240.);
    p.x += (hash(vec2(line, frame)) - .5) * .0022 * vhs + sin(p.y * 5. + time * 1.4) * .0012 * vhs;
    float band = smoothstep(.05, 0., abs(p.y - fract(.85 - time * .09)));
    p.x += band * (noise(vec2(line * .35, frame)) - .35) * .03 * vhs;
    p.x += smoothstep(.022, 0., p.y) * (.035 + .02 * hash(vec2(frame, 4))) * vhs;
    split.x += .0022 * vhs;
  }
  if (glitch > 0.) {
    // Bursts of torn blocks and split colour, with calm moments between them.
    float tick = floor(time * 14.), burst = mix(.3, 1., step(.45, hash(vec2(floor(time * 2.6), 7))));
    float power = glitch * burst;
    float rows = mix(6., 26., hash(vec2(tick, 1))), row = floor(p.y * rows);
    float torn = step(.76, hash(vec2(row, tick)));
    p.x += torn * (hash(vec2(row, tick + 9.)) - .5) * .24 * power;
    vec2 block = floor(p * vec2(9, 16));
    p += step(.955, hash(block + tick)) * (vec2(hash(block + tick + 3.), hash(block - tick)) - .5) * .16 * power;
    split.x += (.006 + .016 * hash(vec2(tick, 5)) + torn * .012) * power;
  }
  if (chromatic_aberration > 0.) {
    vec2 d = p - .5;
    split += d * (.25 + 2.2 * dot(d, d)) * .055 * chromatic_aberration;
  }
  if (mirror > 0.) p.x = 1. - p.x;
  if (flip_vertical > 0.) p.y = 1. - p.y;

  vec4 color;
  if (motion_blur > 0. || split != vec2(0)) {
    // The colours are spread like a prism, instead of showing hard red and blue copies.
    float smear = motion_blur * mix(.35, 1., smoothstep(.05, .5, abs(v.x - .5))) * .07;
    vec4 total = vec4(0);
    vec3 weights = vec3(0);
    float alpha = 0.;
    for (int i = 0; i < 24; i++) {
      float t = (float(i) + .5) / 24. - .5;
      float along = motion_blur > 0. ? fract(float(i) * .618034 + .5) - .5 : 0.;
      vec4 tap = texture(source, p + split * t * 2. + vec2(along * smear, 0));
      vec3 w = split == vec2(0) ? vec3(1) : max(vec3(0), 1. - 2. * abs(t + vec3(.5, 0, -.5)));
      total.rgb += tap.rgb * w;
      weights += w;
      alpha += tap.a;
    }
    color = vec4(total.rgb / weights, alpha / 24.);
    color.rgb = min(color.rgb, color.aaa);
  } else color = texture(source, p);
  color.rgb = clamp(color.rgb + shine * color.a, 0., color.a);
  result = crt_scanlines > 0. ? mix(vec4(0, 0, 0, 1), color, visible) : color;
}`;

const BLUR = `${COMMON}
uniform sampler2D source;
uniform vec2 spread; // One standard deviation, in texture coordinates.
uniform float threshold;
void main() {
  vec4 total = vec4(0);
  float weight = 0.;
  for (int i = -10; i <= 10; i++) {
    float x = float(i) * .27, w = exp(-.5 * x * x);
    vec4 tap = texture(source, v + spread * x);
    if (threshold > 0.) tap.rgb *= smoothstep(threshold, 1., luma(tap.rgb) + .15);
    total += tap * w;
    weight += w;
  }
  result = total / weight;
}`;

/** Colour, texture and finishing, applied to the moved picture. */
const FINISH = `${COMMON}
uniform sampler2D source, blurred, glowNear, glowFar;
uniform float brightness, contrast, exposure, saturation, black_white, sepia, vignette, glow, invert;
uniform float vhs, film_grain, halftone, cartoon, thermal, night_vision, crt_scanlines, soft_blur, sharpen, glitch;
vec3 at(vec2 p) { vec4 c = texture(source, p); return c.a > 0. ? c.rgb / c.a : vec3(0); }
vec3 heat(float x) {
  const vec3 stops[7] = vec3[7](vec3(.01, .01, .12), vec3(.16, .02, .46), vec3(.55, .04, .58), vec3(.9, .2, .28), vec3(1., .54, .07), vec3(1., .86, .24), vec3(1., 1., .92));
  float at = clamp(x, 0., 1.) * 6.;
  int i = min(int(at), 5);
  return mix(stops[i], stops[i + 1], smoothstep(0., 1., at - float(i)));
}
// Kuwahara filter: flat areas become smooth paint while outlines stay crisp.
vec3 paint(vec2 texel) {
  vec3 best = vec3(0);
  float least = 1e9;
  for (int q = 0; q < 4; q++) {
    vec2 way = vec2(q % 2 == 0 ? 1 : -1, q < 2 ? 1 : -1);
    vec3 mean = vec3(0), square = vec3(0);
    for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
      vec3 c = at(v + vec2(x, y) * way * texel);
      mean += c;
      square += c * c;
    }
    mean /= 16.;
    float spread = dot(abs(square / 16. - mean * mean), vec3(1));
    if (spread < least) { least = spread; best = mean; }
  }
  return best;
}
void main() {
  vec2 px = 1. / size;
  float alpha = texture(source, v).a;
  vec3 c = at(v);
  float frame = floor(time * 24.);

  if (cartoon > 0.) {
    vec2 step1 = px * max(1., unit * 2.2);
    vec3 flatColor = paint(step1 * .9);
    float l = luma(flatColor), levels = 7.;
    float stepped = (floor(l * levels) + smoothstep(.3, .7, fract(l * levels))) / levels;
    flatColor = mix(vec3(luma(flatColor)), flatColor, 1.35) * mix(1., (stepped + .03) / (l + .03), .75);
    float tl = luma(at(v + step1 * vec2(-1, 1))), t = luma(at(v + step1 * vec2(0, 1))), tr = luma(at(v + step1));
    float le = luma(at(v - step1 * vec2(1, 0))), ri = luma(at(v + step1 * vec2(1, 0)));
    float bl = luma(at(v - step1)), b = luma(at(v - step1 * vec2(0, 1))), br = luma(at(v + step1 * vec2(1, -1)));
    float edge = length(vec2(tr + 2. * ri + br - tl - 2. * le - bl, tl + 2. * t + tr - bl - 2. * b - br));
    flatColor *= 1. - smoothstep(.28, .75, edge) * .88;
    c = mix(c, clamp(flatColor, 0., 1.), cartoon);
  }
  if (sharpen > 0.) {
    // Unsharp mask with a limit, so edges gain clarity without white halos.
    vec2 o = px * max(1., unit * 1.4);
    vec3 around = (at(v + vec2(o.x, 0)) + at(v - vec2(o.x, 0)) + at(v + vec2(0, o.y)) + at(v - vec2(0, o.y))) * .15
      + (at(v + o) + at(v - o) + at(v + vec2(o.x, -o.y)) + at(v + vec2(-o.x, o.y))) * .1;
    float detail = luma(c - around);
    c += clamp(detail * 2.6 * sharpen, -.16, .16);
  }
  if (soft_blur > 0.) {
    vec4 soft = texture(blurred, v);
    c = mix(c, soft.rgb / max(soft.a, 1e-3), smoothstep(0., .08, soft_blur));
    alpha = mix(alpha, soft.a, smoothstep(0., .08, soft_blur));
  }
  if (vhs > 0.) {
    // Tape keeps brightness sharper than colour, so only the colour smears sideways.
    vec3 smear = vec3(0);
    for (int i = 0; i < 8; i++) smear += at(v - vec2(float(i) * 2.6 - 4., 0) * unit * px * (1. + vhs));
    smear /= 8.;
    float l = mix(luma(c), luma(at(v + vec2(1.6 * unit * px.x, 0))), .4);
    c = mix(c, l + (smear - luma(smear)) * 1.25, vhs);
  }
  c = max(c, 0.);

  if (exposure != 0.) {
    // Works in linear light like a camera stop, and rolls highlights off instead of clipping them.
    vec3 x = pow(c, vec3(2.2)) * exp2(exposure * 1.7);
    vec3 rolled = mix(x, .7 + .3 * (1. - exp(-(x - .7) / .3)), step(.7, x));
    c = pow(exposure > 0. ? mix(x, rolled, min(1., exposure * 5.)) : x, vec3(1. / 2.2));
  }
  if (brightness != 0.) c = pow(min(c, 1.), vec3(exp2(-brightness * 1.25))); // Black and white points stay put.
  if (contrast > 0.) c = mix(c, .5 + .5 * tanh((min(c, 1.) - .5) * 5.) / tanh(2.5), contrast);
  else if (contrast < 0.) c = mix(c, vec3(.5) + (c - .5) * .3, -contrast);
  if (saturation != 0.) {
    // Vibrance: muted colours move most, so skin and already vivid colours don't blow out.
    float vivid = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    c = mix(vec3(luma(c)), c, saturation > 0. ? 1. + saturation * 1.5 * (1. - .75 * vivid) : 1. + saturation);
  }
  c = clamp(c, 0., 1.);

  if (black_white > 0.) {
    float l = dot(c, vec3(.34, .55, .11));
    c = mix(c, vec3(mix(l, l * l * (3. - 2. * l), .45)), black_white);
  }
  if (sepia > 0.) {
    float l = luma(c);
    c = mix(c, mix(mix(vec3(.09, .05, .03), vec3(.67, .48, .31), smoothstep(0., .55, l)), vec3(1., .94, .82), smoothstep(.4, 1., l)), sepia);
  }
  if (invert > 0.) c = 1. - c;
  if (glow > 0.) {
    vec3 light = texture(glowNear, v).rgb * .4 + texture(glowFar, v).rgb * .6;
    c = 1. - (1. - c) * (1. - clamp(light * vec3(1.06, 1., .93) * glow, 0., 1.));
  }
  if (thermal > 0.) c = mix(c, heat(pow(luma(c), .8) + (noise(v * size / unit * .25 + frame) - .5) * .035), thermal);
  if (halftone > 0.) {
    // Ink dots on paper: darker areas print larger dots.
    float cell = 13. * unit;
    mat2 turn = mat2(.7071, .7071, -.7071, .7071);
    vec2 grid = turn * (v * size) / cell, middle = floor(grid) + .5;
    vec3 ink = at(transpose(turn) * middle * cell * px);
    float l = luma(ink), radius = sqrt(1. - l) * .8;
    float dotShape = smoothstep(radius + .75 / cell, radius - .75 / cell, length(grid - middle));
    ink = clamp(mix(vec3(l), ink, 1.7), 0., 1.) * .82;
    c = mix(c, mix(vec3(.98, .96, .91), ink, dotShape), halftone);
  }
  if (night_vision > 0.) {
    float l = pow(luma(c), .62) * 1.12 + (noise(v * size / unit * .55 + frame * 17.) - .5) * .2;
    float tube = 1. - smoothstep(.38, .82, length((v - .5) * vec2(min(size.x / size.y, 1.35), 1)));
    float lines = .93 + .07 * sin(v.y * 1080. * 1.4);
    c = mix(c, (vec3(.1, 1., .32) * l + vec3(.55, .3, .5) * smoothstep(.75, 1.15, l)) * lines * mix(.2, 1., tube), night_vision);
  }
  if (vhs > 0.) {
    float line = floor(v.y * 240.);
    float band = smoothstep(.05, 0., abs(v.y - fract(.85 - time * .09))) + smoothstep(.022, 0., v.y);
    float fade = smoothstep(1.4, 3., size.y / 240.);
    vec3 tape = mix(vec3(.055, .045, .075), vec3(.95, .94, .9), c);
    tape += (noise(vec2(v.x * 420., line + frame * 31.)) - .5) * .1;
    tape += band * step(.8, noise(vec2(v.x * 46. + frame * 13., line * 1.7 + frame))) * .5;
    tape *= 1. - .13 * (.5 + .5 * fade * cos(v.y * 240. * 6.2832)); // Lines too fine to show still darken evenly.
    c = mix(c, tape, vhs);
  }
  if (glitch > 0.) {
    float tick = floor(time * 14.), row = floor(v.y * 90.);
    c += step(.985, hash(vec2(row, tick))) * vec3(.12, .3, .34) * glitch;
    c *= 1. - .06 * glitch * mix(.5, step(.5, fract(v.y * 180.)), smoothstep(1.4, 3., size.y / 180.));
  }
  if (crt_scanlines > 0.) {
    // Bright areas bloom over the gaps between lines, as on a real tube.
    float l = luma(c), fade = smoothstep(1.6, 3.2, size.y / 270.);
    float gaps = .5 + .5 * fade * cos(v.y * 270. * 6.2832);
    c *= 1. - gaps * mix(.62, .25, l) * crt_scanlines;
    float stripe = mod(floor(v.x * size.x / max(1., unit * 1.4)), 3.);
    c *= mix(vec3(1), vec3(stripe == 0. ? 1.22 : .86, stripe == 1. ? 1.22 : .86, stripe == 2. ? 1.22 : .86), crt_scanlines * .4);
    c *= 1. + .12 * crt_scanlines;
  }
  if (vignette > 0.) {
    vec2 d = (v - .5) * 1.4;
    float fall = 1. + dot(d, d) * 1.15 * vignette;
    c *= 1. / (fall * fall);
  }
  if (film_grain > 0.) {
    // Strongest in the midtones, like silver grain, and new for every film frame.
    vec2 g = v * size / max(1., unit * 1.7);
    float l = luma(clamp(c, 0., 1.)), middle = 1. - pow(abs(2. * l - 1.), 2.) * .75;
    vec3 speck = vec3(noise(g + frame * 37.) + hash(floor(g * 1.6) + frame * 11.) - 1.);
    speck += (vec3(noise(g + 91. + frame), noise(g + 47. - frame), noise(g + 13. + frame * 3.)) - .5) * .35;
    c += speck * .24 * middle * film_grain;
  }
  // A trace of noise hides colour steps in smooth gradients.
  c += (hash(v * size + 5.) - .5) / 255.;
  result = vec4(clamp(c, 0., 1.) * alpha, alpha);
}`;

type Program = { program: WebGLProgram; uniforms: Map<string, WebGLUniformLocation> };
type Target = { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number };

function createRenderer() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
  if (!gl) throw new Error("Video effects need WebGL 2. Update your browser or turn on hardware acceleration in its settings.");

  const compile = (type: number, code: string) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    return shader;
  };
  const link = (fragment: string): Program => {
    const program = gl.createProgram()!;
    const shaders = [compile(gl.VERTEX_SHADER, VERTEX), compile(gl.FRAGMENT_SHADER, fragment)];
    shaders.forEach((shader) => gl.attachShader(program, shader));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      const reason = shaders.map((shader) => gl.getShaderInfoLog(shader)).filter(Boolean).join(" ") || gl.getProgramInfoLog(program);
      throw new Error(`The effects could not be prepared: ${reason}`);
    }
    shaders.forEach((shader) => gl.deleteShader(shader));
    const uniforms = new Map<string, WebGLUniformLocation>();
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let index = 0; index < count; index += 1) {
      const name = gl.getActiveUniform(program, index)!.name;
      uniforms.set(name, gl.getUniformLocation(program, name)!);
    }
    return { program, uniforms };
  };
  const geometry = link(GEOMETRY);
  const blur = link(BLUR);
  const finish = link(FINISH);

  const createTexture = (wrap: number) => {
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return texture;
  };
  const input = createTexture(gl.MIRRORED_REPEAT);
  const targets = new Map<string, Target>();
  const getTarget = (name: string, width: number, height: number) => {
    let target = targets.get(name);
    if (!target) {
      target = { texture: createTexture(gl.CLAMP_TO_EDGE), framebuffer: gl.createFramebuffer()!, width: 0, height: 0 };
      targets.set(name, target);
    }
    if (target.width !== width || target.height !== height) {
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
      target.width = width;
      target.height = height;
    }
    return target;
  };

  const draw = ({ program, uniforms }: Program, target: Target | null, textures: Record<string, WebGLTexture>, values: Record<string, number | [number, number]>) => {
    const width = target?.width ?? canvas.width;
    const height = target?.height ?? canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    Object.entries(textures).forEach(([name, texture], index) => {
      gl.activeTexture(gl.TEXTURE0 + index);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(uniforms.get(name) ?? null, index);
    });
    gl.activeTexture(gl.TEXTURE0);
    uniforms.forEach((location, name) => {
      if (name in textures) return;
      const value = name === "size" ? [width, height] as [number, number] : values[name] ?? 0;
      if (typeof value === "number") gl.uniform1f(location, value);
      else gl.uniform2f(location, value[0], value[1]);
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const render = (source: HTMLCanvasElement, amounts: EffectAmounts, time: number) => {
    const { width, height } = source;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const unit = Math.min(width, height) / 1080;
    const values: Record<string, number> = { unit, time };
    Object.entries(amounts).forEach(([id, amount]) => { values[id.replace(/-/g, "_")] = amount; });

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, input);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    const moved = getTarget("moved", width, height);
    draw(geometry, moved, { source: input }, values);
    /** Blurs at a reduced size: large blurs look the same and take a fraction of the time. */
    const soften = (name: string, from: Target, divide: number, radius: number, threshold: number) => {
      const smallWidth = Math.max(1, Math.round(width / divide));
      const smallHeight = Math.max(1, Math.round(height / divide));
      const across = getTarget(`${name}-across`, smallWidth, smallHeight);
      const down = getTarget(name, smallWidth, smallHeight);
      draw(blur, across, { source: from.texture }, { ...values, spread: [radius * unit / width, 0], threshold });
      draw(blur, down, { source: across.texture }, { ...values, spread: [0, radius * unit / height], threshold: 0 });
      return down;
    };
    const blurred = amounts["soft-blur"] ? soften("blurred", moved, 2, amounts["soft-blur"] * 22, 0) : moved;
    const near = amounts.glow ? soften("glow-near", moved, 4, 16, 0.5) : moved;
    const far = amounts.glow ? soften("glow-far", near, 8, 58, 0) : moved;
    draw(finish, null, { source: moved.texture, blurred: blurred.texture, glowNear: near.texture, glowFar: far.texture }, values);
  };
  return { canvas, gl, render };
}

let renderer: ReturnType<typeof createRenderer> | null = null;

/** Draws the effects over a canvas's own picture. The preview, export and thumbnails all use this, so they match. */
export function renderEffects(context: CanvasRenderingContext2D, amounts: EffectAmounts, time: number) {
  const { canvas } = context;
  if (!canvas.width || !canvas.height) return;
  // The browser can take the graphics context away, for example after the computer sleeps.
  if (!renderer || renderer.gl.isContextLost()) renderer = createRenderer();
  renderer.render(canvas, amounts, time);
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.filter = "none";
  context.globalCompositeOperation = "copy";
  context.drawImage(renderer.canvas, 0, 0);
  context.restore();
}
