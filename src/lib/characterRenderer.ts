import { FaceLandmarker } from "@mediapipe/tasks-vision";
import { EYES, FACE_OVAL, LANDMARK_COUNT, LOWER_LIP, UPPER_LIP, rotationFrom, steadyCenter, type CharacterPlacement, type CharacterPose, type Landmarks } from "./characterMotion";

/** Squares along each side of the grid that bends the hair, neck and body. */
const GRID = 72;
/** The person mask is a square this many points wide. */
export const MASK_SIZE = 256;

const QUAD = `#version 300 es
in vec2 position; out vec2 uv;
void main() { uv = position * 0.5 + 0.5; gl_Position = vec4(position, 0.0, 1.0); }`;

// Rows of video frames start at the top, so "uv" is flipped wherever the frame or mask is read.
const HOLE = `#version 300 es
precision highp float; in vec2 uv; out vec4 color;
uniform sampler2D frame, mask; uniform float spread;
void main() {
  vec2 at = vec2(uv.x, 1.0 - uv.y); float person = texture(mask, at).r;
  for (int i = 0; i < 16; i++) { float angle = float(i) * 0.3927; float ring = i % 2 == 0 ? 1.0 : 0.5;
    person = max(person, texture(mask, at + vec2(cos(angle), sin(angle)) * spread * ring).r); }
  float keep = 1.0 - smoothstep(0.12, 0.4, person);
  color = vec4(texture(frame, at).rgb * keep, keep);
}`;

// Fills the space behind the person from the scenery around them, using ever larger averages of it.
const SCENE = `#version 300 es
precision highp float; in vec2 uv; out vec4 color;
uniform sampler2D frame, room; uniform float levels;
void main() {
  vec4 filled = vec4(0.0);
  for (float level = 1.0; level <= levels; level += 0.5) { filled += (1.0 - filled.a) * textureLod(room, uv, level); if (filled.a > 0.99) break; }
  float keep = textureLod(room, uv, 0.0).a;
  color = vec4(mix(filled.rgb / max(filled.a, 0.001), texture(frame, vec2(uv.x, 1.0 - uv.y)).rgb, keep), 1.0);
}`;

const MESH = `#version 300 es
in vec2 point; in vec2 at; in float strength; uniform vec2 size; out vec2 uv; out float amount;
void main() { uv = at; amount = strength; gl_Position = vec4(point.x / size.x * 2.0 - 1.0, 1.0 - point.y / size.y * 2.0, 0.0, 1.0); }`;

const PICTURE = `#version 300 es
precision highp float; in vec2 uv; in float amount; out vec4 color; uniform sampler2D picture;
void main() { color = texture(picture, uv) * amount; }`;

// Inside the mouth, "amount" is how open it is: teeth and tongue come from the speaker, darker near the lips.
const MOUTH = `#version 300 es
precision highp float; in vec2 uv; in float amount; out vec4 color; uniform sampler2D picture;
void main() { color = vec4(mix(vec3(0.16, 0.05, 0.05), texture(picture, uv).rgb * 0.92, amount), 1.0); }`;

const INTERIOR = { width: 256, height: 160 };

/** Teeth and tongue for a mouth that isn't borrowed from a speaker. The top edge sits at the upper lip. */
function paintInterior() {
  const canvas = document.createElement("canvas");
  canvas.width = INTERIOR.width;
  canvas.height = INTERIOR.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The character's mouth could not be drawn.");
  const { width, height } = INTERIOR;
  const dark = context.createLinearGradient(0, 0, 0, height);
  dark.addColorStop(0, "#3a1414");
  dark.addColorStop(0.45, "#260b0c");
  dark.addColorStop(1, "#4a1b1c");
  context.fillStyle = dark;
  context.fillRect(0, 0, width, height);
  context.filter = "blur(7px)";
  context.fillStyle = "#a34f4f";
  context.beginPath();
  context.ellipse(width / 2, height * 0.98, width * 0.3, height * 0.36, 0, 0, Math.PI * 2);
  context.fill();
  context.filter = "blur(2.2px)";
  const shade = context.createLinearGradient(width * 0.1, 0, width * 0.9, 0);
  shade.addColorStop(0, "#8a7a70");
  shade.addColorStop(0.25, "#eae1d8");
  shade.addColorStop(0.5, "#f7f1ea");
  shade.addColorStop(0.75, "#eae1d8");
  shade.addColorStop(1, "#8a7a70");
  context.fillStyle = shade;
  context.beginPath();
  context.moveTo(width * 0.1, -4);
  context.lineTo(width * 0.9, -4);
  context.quadraticCurveTo(width * 0.84, height * 0.17, width * 0.5, height * 0.24);
  context.quadraticCurveTo(width * 0.16, height * 0.17, width * 0.1, -4);
  context.fill();
  return canvas;
}

type Mesh = { array: WebGLVertexArrayObject; data: Float32Array; buffer: WebGLBuffer; count: number };

const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The face mesh as triangles. The library lists it as edges, three in a row for each triangle. */
function faceTriangles() {
  const edges = FaceLandmarker.FACE_LANDMARKS_TESSELATION;
  const triangles: number[] = [];
  for (let index = 0; index + 2 < edges.length; index += 3) triangles.push(edges[index].start, edges[index + 1].start, edges[index + 2].start);
  return triangles;
}

/** Two rows of `columns` points joined into triangles, `rows` deep. */
function stripIndices(columns: number, rows: number) {
  const indices: number[] = [];
  for (let row = 0; row < rows - 1; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const a = row * columns + column;
      indices.push(a, a + 1, a + columns, a + 1, a + columns + 1, a + columns);
    }
  }
  return indices;
}

export function findHeadTop(picture: HTMLCanvasElement) {
  const context = picture.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("The character picture could not be read.");
  const { data } = context.getImageData(0, 0, picture.width, picture.height);
  for (let y = 0; y < picture.height; y += 1) {
    for (let x = 0; x < picture.width; x += 4) if (data[(y * picture.width + x) * 4 + 3] > 128) return y;
  }
  return 0;
}

/** Draws a character over the person in each video frame. */
export class CharacterRenderer {
  readonly canvas = document.createElement("canvas");
  private readonly gl: WebGL2RenderingContext;
  private readonly programs: Record<"hole" | "scene" | "picture" | "mouth", WebGLProgram>;
  private readonly textures: Record<"frame" | "mask" | "room" | "picture" | "interior", WebGLTexture>;
  private readonly roomTarget: WebGLFramebuffer;
  private readonly roomSize: [number, number];
  private readonly quad: WebGLVertexArrayObject;
  private readonly body: Mesh;
  private readonly face: Mesh;
  private readonly mouth: Mesh;
  private readonly eyes: Mesh;
  private readonly center: [number, number, number];
  private readonly faceHeight: number;
  /** For each grid point: resting x, y, depth and how much it follows the head. */
  private readonly rest = new Float32Array((GRID + 1) ** 2 * 4);
  /** How strongly each point on the edge of the face pulls each grid point. */
  private readonly pull = new Float32Array((GRID + 1) ** 2 * FACE_OVAL.length);
  private readonly moved = new Float32Array(LANDMARK_COUNT * 3);

  constructor(private readonly width: number, private readonly height: number, picture: HTMLCanvasElement, private readonly portrait: Landmarks) {
    this.canvas.width = width;
    this.canvas.height = height;
    const gl = this.canvas.getContext("webgl2", { alpha: false, antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error("Animated characters need WebGL 2. Update your browser or turn on hardware acceleration.");
    this.gl = gl;
    this.programs = { hole: this.program(QUAD, HOLE), scene: this.program(QUAD, SCENE), picture: this.program(MESH, PICTURE), mouth: this.program(MESH, MOUTH) };
    const wide = gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float");
    this.roomSize = [Math.max(2, Math.round(width / 2)), Math.max(2, Math.round(height / 2))];
    this.textures = { frame: this.texture(false), mask: this.texture(false), room: this.texture(true), picture: this.texture(true), interior: this.texture(false) };
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paintInterior());
    gl.bindTexture(gl.TEXTURE_2D, this.textures.room);
    const levels = Math.floor(Math.log2(Math.max(...this.roomSize))) + 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, wide ? gl.RGBA16F : gl.RGBA8, ...this.roomSize);
    this.roomTarget = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.roomTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.textures.room, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, this.textures.picture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);

    this.quad = gl.createVertexArray()!;
    gl.bindVertexArray(this.quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.center = steadyCenter(portrait);
    const at = (index: number) => [portrait[index * 3], portrait[index * 3 + 1], portrait[index * 3 + 2]] as const;
    this.faceHeight = Math.hypot(at(152)[0] - at(10)[0], at(152)[1] - at(10)[1]);
    const size = picture.width;
    const chin = at(152)[1];
    this.body = this.mesh((GRID + 1) ** 2, stripIndices(GRID + 1, GRID + 1));
    const reach = this.faceHeight * 0.12;
    for (let row = 0; row <= GRID; row += 1) {
      for (let column = 0; column <= GRID; column += 1) {
        const point = row * (GRID + 1) + column;
        const x = column / GRID * size;
        const y = row / GRID * picture.height;
        let depth = 0;
        let depthWeight = 0;
        let nearest = Number.POSITIVE_INFINITY;
        let total = 0.25;
        FACE_OVAL.forEach((landmark, index) => {
          const [px, py, pz] = at(landmark);
          const distance = Math.hypot(px - x, py - y);
          nearest = Math.min(nearest, distance);
          const near = 1 / (distance * distance + 25);
          depth += pz * near;
          depthWeight += near;
          const share = Math.exp(-distance * distance / (2 * reach * reach));
          this.pull[point * FACE_OVAL.length + index] = share;
          total += share;
        });
        for (let index = 0; index < FACE_OVAL.length; index += 1) this.pull[point * FACE_OVAL.length + index] /= total;
        this.rest.set([
          x, y,
          // Hair and ears sit behind the face, so they shift the other way when the head turns.
          depth / depthWeight + Math.min(this.faceHeight * 0.25, nearest * 0.35),
          1 - smoothstep(chin - this.faceHeight * 0.05, chin + this.faceHeight * 0.8, y),
        ], point * 4);
        this.body.data.set([x, y, x / size, y / picture.height, 1], point * 5);
      }
    }
    const oval = new Set(FACE_OVAL);
    this.face = this.mesh(LANDMARK_COUNT, faceTriangles());
    for (let index = 0; index < LANDMARK_COUNT; index += 1) {
      const [x, y] = at(index);
      // Fading out at the edge hides the seam between the face and the head around it.
      this.face.data.set([x, y, x / size, y / picture.height, oval.has(index) ? 0 : 1], index * 5);
    }
    this.mouth = this.mesh(UPPER_LIP.length * 2, stripIndices(UPPER_LIP.length, 2));
    const lids = EYES[0].upper.length;
    this.eyes = this.mesh(lids * 3 * 2, [...stripIndices(lids, 3), ...stripIndices(lids, 3).map((index) => index + lids * 3)]);
    this.pictureSize = [size, picture.height];
  }

  private readonly pictureSize: [number, number];

  private program(vertex: string, fragment: string) {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    ["position", "at", "strength"].forEach((name, index) => gl.bindAttribLocation(program, index, name));
    if (vertex === MESH) gl.bindAttribLocation(program, 0, "point");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`The character renderer could not start: ${gl.getProgramInfoLog(program) ?? "unknown error"}`);
    return program;
  }

  private texture(mipmaps: boolean) {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    return texture;
  }

  /** Each vertex holds a position in the frame, a position in the picture and a strength. */
  private mesh(points: number, indices: number[]): Mesh {
    const { gl } = this;
    const array = gl.createVertexArray()!;
    const buffer = gl.createBuffer()!;
    const data = new Float32Array(points * 5);
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    [[2, 0], [2, 8], [1, 16]].forEach(([length, offset], index) => {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, length, gl.FLOAT, false, 20, offset);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    return { array, buffer, data, count: indices.length };
  }

  private bind(program: WebGLProgram, samplers: Record<string, WebGLTexture>) {
    const { gl } = this;
    gl.useProgram(program);
    Object.entries(samplers).forEach(([name, texture], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(gl.getUniformLocation(program, name), unit);
    });
  }

  private drawMesh(mesh: Mesh, program: WebGLProgram, texture: WebGLTexture) {
    const { gl } = this;
    this.bind(program, { picture: texture });
    gl.uniform2f(gl.getUniformLocation(program, "size"), this.width, this.height);
    gl.bindVertexArray(mesh.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, mesh.data);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  }

  /** `mask` is how likely each of its 256 × 256 points is to be the person. */
  draw(frame: TexImageSource, mask: Float32Array, pose: CharacterPose, placement: CharacterPlacement, bodyAt: { x: number; y: number }) {
    const { gl } = this;
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures.frame);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
    gl.bindTexture(gl.TEXTURE_2D, this.textures.mask);
    const bytes = new Uint8Array(mask.length);
    for (let index = 0; index < mask.length; index += 1) bytes[index] = mask[index] * 255;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, MASK_SIZE, MASK_SIZE, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);

    gl.bindVertexArray(this.quad);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.roomTarget);
    gl.viewport(0, 0, ...this.roomSize);
    this.bind(this.programs.hole, { frame: this.textures.frame, mask: this.textures.mask });
    gl.uniform1f(gl.getUniformLocation(this.programs.hole, "spread"), 0.024);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures.room);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.bind(this.programs.scene, { frame: this.textures.frame, room: this.textures.room });
    gl.uniform1f(gl.getUniformLocation(this.programs.scene, "levels"), Math.log2(Math.max(...this.roomSize)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.shape(pose, placement, bodyAt);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawMesh(this.body, this.programs.picture, this.textures.picture);
    this.drawMesh(this.mouth, this.programs.mouth, pose.mouth ? this.textures.frame : this.textures.interior);
    this.drawMesh(this.eyes, this.programs.picture, this.textures.picture);
    this.drawMesh(this.face, this.programs.picture, this.textures.picture);
  }

  /** Moves every point of the character to where the pose puts it. */
  private shape(pose: CharacterPose, placement: CharacterPlacement, bodyAt: { x: number; y: number }) {
    const { portrait, moved, center, faceHeight, rest, pull } = this;
    const [pictureWidth, pictureHeight] = this.pictureSize;
    for (let index = 0; index < moved.length; index += 1) moved[index] = portrait[index] + pose.expression[index];

    EYES.forEach((eye, side) => {
      const closed = pose.blink[side] * 0.94;
      eye.upper.forEach((upper, column) => {
        const lower = eye.lower[column];
        for (let axis = 0; axis < 3; axis += 1) {
          const top = portrait[upper * 3 + axis];
          const bottom = portrait[lower * 3 + axis];
          moved[lower * 3 + axis] = bottom;
          moved[upper * 3 + axis] = top + (bottom - top) * closed;
        }
      });
      // The fold above the eye comes down part of the way with the lid.
      eye.fold.forEach((fold, column) => {
        const drop = portrait[eye.lower[column + 1] * 3 + 1] - portrait[eye.upper[column + 1] * 3 + 1];
        moved[fold * 3] = portrait[fold * 3] + pose.expression[fold * 3] * 0.3;
        moved[fold * 3 + 1] = portrait[fold * 3 + 1] + pose.expression[fold * 3 + 1] * 0.3 + drop * closed * 0.4;
      });
    });

    // Lips that would pass through each other meet in the middle instead.
    let open = 0;
    UPPER_LIP.forEach((upper, column) => {
      const lower = LOWER_LIP[column];
      if (upper === lower) return;
      const gap = moved[lower * 3 + 1] - moved[upper * 3 + 1];
      open = Math.max(open, gap);
      if (gap < 0) moved[lower * 3 + 1] = moved[upper * 3 + 1] = (moved[lower * 3 + 1] + moved[upper * 3 + 1]) / 2;
    });

    const r = rotationFrom(pose.yaw, pose.pitch, pose.roll);
    const scale = pose.scale * placement.size;
    const limit = faceHeight * scale * 0.4;
    const headX = Math.min(limit, Math.max(-limit, pose.x - bodyAt.x));
    const headY = Math.min(limit, Math.max(-limit, pose.y - bodyAt.y));
    const place = (target: Float32Array, offset: number, x: number, y: number, z: number, follow: number) => {
      const dx = x - center[0];
      const dy = y - center[1];
      const dz = z - center[2];
      const turnedX = r[0] * dx + r[1] * dy + r[2] * dz;
      const turnedY = r[3] * dx + r[4] * dy + r[5] * dz;
      target[offset] = (dx + (turnedX - dx) * follow) * scale + bodyAt.x + headX * follow;
      target[offset + 1] = (dy + (turnedY - dy) * follow) * scale + bodyAt.y + headY * follow + placement.offsetY;
    };

    const ovals = FACE_OVAL.length;
    for (let point = 0; point < (GRID + 1) ** 2; point += 1) {
      let x = rest[point * 4];
      let y = rest[point * 4 + 1];
      for (let index = 0; index < ovals; index += 1) {
        const share = pull[point * ovals + index];
        if (share < 0.002) continue;
        x += pose.expression[FACE_OVAL[index] * 3] * share;
        y += pose.expression[FACE_OVAL[index] * 3 + 1] * share;
      }
      place(this.body.data, point * 5, x, y, rest[point * 4 + 2], rest[point * 4 + 3]);
    }
    for (let index = 0; index < LANDMARK_COUNT; index += 1) {
      place(this.face.data, index * 5, moved[index * 3], moved[index * 3 + 1], moved[index * 3 + 2], 1);
    }

    const showing = smoothstep(faceHeight * 0.008, faceHeight * 0.035, open);
    const columns = UPPER_LIP.length;
    const mouth = pose.mouth;
    let middleX = 0;
    let middleY = 0;
    for (let index = 0; mouth && index < columns * 2; index += 1) {
      middleX += mouth[index * 2] / (columns * 2);
      middleY += mouth[index * 2 + 1] / (columns * 2);
    }
    const mouthWidth = Math.max(1, moved[UPPER_LIP[columns - 1] * 3] - moved[UPPER_LIP[0] * 3]);
    [...UPPER_LIP, ...LOWER_LIP].forEach((landmark, index) => {
      place(this.mouth.data, index * 5, moved[landmark * 3], moved[landmark * 3 + 1], moved[landmark * 3 + 2], 1);
      if (mouth) {
        // Reading slightly inside the speaker's lips keeps the lips themselves out of the picture.
        this.mouth.data[index * 5 + 2] = (middleX + (mouth[index * 2] - middleX) * 0.88) / this.width;
        this.mouth.data[index * 5 + 3] = (middleY + (mouth[index * 2 + 1] - middleY) * 0.82) / this.height;
      } else {
        // The teeth keep their size and place under the upper lip while the jaw opens below them.
        const top = UPPER_LIP[index % columns] * 3;
        const gap = Math.max(0, moved[landmark * 3 + 1] - moved[top + 1]);
        this.mouth.data[index * 5 + 2] = (moved[landmark * 3] - moved[UPPER_LIP[0] * 3]) / mouthWidth;
        this.mouth.data[index * 5 + 3] = Math.min(1, gap / (mouthWidth * INTERIOR.height / INTERIOR.width) + 0.03);
      }
      const edge = index % columns === 0 || index % columns === columns - 1 ? 0.35 : 0.8;
      this.mouth.data[index * 5 + 4] = showing * edge;
    });

    EYES.forEach((eye, side) => {
      const lids = eye.upper.length;
      const width = Math.abs(portrait[eye.upper[0] * 3] - portrait[eye.upper[lids - 1] * 3]);
      for (let column = 0; column < lids; column += 1) {
        const top = eye.upper[column] * 3;
        const bottom = eye.lower[column] * 3;
        const look = Math.sin(Math.PI * column / (lids - 1));
        for (let row = 0; row < 3; row += 1) {
          const mix = row / 2;
          const x = moved[top] + (moved[bottom] - moved[top]) * mix;
          const y = moved[top + 1] + (moved[bottom + 1] - moved[top + 1]) * mix;
          const offset = (side * lids * 3 + row * lids + column) * 5;
          place(this.eyes.data, offset, x, y, moved[top + 2] + (moved[bottom + 2] - moved[top + 2]) * mix, 1);
          // The eyeball stays still while the lids pass over it, and slides a little when the eyes look around.
          const slide = row === 1 ? look * width : 0;
          this.eyes.data[offset + 2] = (x - pose.gaze[0] * slide * 0.13) / pictureWidth;
          this.eyes.data[offset + 3] = (y - pose.gaze[1] * slide * 0.05) / pictureHeight;
          this.eyes.data[offset + 4] = 1;
        }
      }
    });
  }

  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
