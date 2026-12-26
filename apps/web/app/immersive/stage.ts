import { FULLSCREEN_VERTEX, POINTS_FRAGMENT, POINTS_VERTEX, sceneFragment, type SceneShader } from "./shaders";

const UNIFORMS = ["uR", "uM", "uT", "uD", "uB", "uE", "uF", "uA", "uMode"] as const;
type Program = { program: WebGLProgram; at: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null> };
type Picture = "album" | "sunset";

/** Draws one full-screen scene with WebGL 2 and fades between scenes. */
export class Stage {
  readonly pointer = { x: 0, y: 0 };
  depth = 0;
  bass = 0;
  energy = 0;

  private readonly gl: WebGL2RenderingContext;
  private readonly programs = new Map<SceneShader | "points", Program>();
  private readonly textures: Record<Picture, WebGLTexture>;
  private shader: SceneShader;
  private picture: Picture;
  private time = 40;
  private shownDepth = 0;
  private readonly look = { x: 0, y: 0 };
  private scale = 0.7;
  private frames = 0;
  private spent = 0;

  /** Returns null when this browser cannot draw the scenes, so the page can show a still picture. */
  static create(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement, shader: SceneShader, picture: Picture) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    return gl && new Stage(gl, canvas, overlay, shader, picture);
  }

  private constructor(
    gl: WebGL2RenderingContext, private readonly canvas: HTMLCanvasElement, private readonly overlay: HTMLCanvasElement,
    shader: SceneShader, picture: Picture,
  ) {
    this.gl = gl;
    this.shader = shader;
    this.picture = picture;
    gl.bindVertexArray(gl.createVertexArray());
    this.textures = { album: this.blank(), sunset: this.blank() };
  }

  setPicture(name: Picture, source: TexImageSource) {
    const { gl } = this;
    if (name === this.picture) this.fadeOut();
    gl.bindTexture(gl.TEXTURE_2D, this.textures[name]);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }

  show(shader: SceneShader, picture: Picture) {
    if (shader === this.shader && picture === this.picture) return;
    this.fadeOut();
    this.shader = shader;
    this.picture = picture;
  }

  /** Move time forward by `seconds`; `speed` 0 keeps the scene still. */
  step(seconds: number, speed: number) {
    const ease = 1 - Math.exp(-seconds * 1.1);
    this.time += seconds * speed;
    this.shownDepth += (this.depth - this.shownDepth) * ease;
    this.look.x += (this.pointer.x - this.look.x) * ease * 2;
    this.look.y += (this.pointer.y - this.look.y) * ease * 2;
  }

  /** Draw fewer pixels when the computer cannot keep up. */
  adapt(seconds: number) {
    this.spent += seconds;
    if (++this.frames < 45) return;
    if (this.spent / this.frames > 0.03 && this.scale > 0.36) this.scale *= 0.82;
    this.frames = 0;
    this.spent = 0;
  }

  draw() {
    const { gl, canvas } = this;
    const ratio = this.scale * Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.max(1, Math.round(window.innerWidth * ratio));
    const height = Math.max(1, Math.round(window.innerHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[this.picture]);
    this.run(this.shader);
    if (this.shader === "spine") this.run("points", 0, 26_000);
    if (this.shader === "dust") this.run("points", 1, 36_100);
  }

  private blank() {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([40, 40, 60, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  /** Copy the current picture to the overlay and let it fade, so scenes never cut hard. */
  private fadeOut() {
    const { overlay, canvas } = this;
    this.draw();
    overlay.width = canvas.width;
    overlay.height = canvas.height;
    overlay.getContext("2d")?.drawImage(canvas, 0, 0);
    overlay.getAnimations().forEach((animation) => animation.cancel());
    overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1100, easing: "ease" });
  }

  private run(name: SceneShader | "points", mode = 0, points = 0) {
    const { gl, canvas } = this;
    const { program, at } = this.compiled(name);
    gl.useProgram(program);
    gl.uniform2f(at.uR, canvas.width, canvas.height);
    gl.uniform2f(at.uM, this.look.x, this.look.y);
    gl.uniform1f(at.uT, this.time);
    gl.uniform1f(at.uD, this.shownDepth);
    gl.uniform1f(at.uB, this.bass);
    gl.uniform1f(at.uE, this.energy);
    gl.uniform1f(at.uF, 1);
    gl.uniform1i(at.uA, 0);
    gl.uniform1f(at.uMode, mode);
    if (!points) return gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.POINTS, 0, points);
    gl.disable(gl.BLEND);
  }

  private compiled(name: SceneShader | "points") {
    const known = this.programs.get(name);
    if (known) return known;
    const { gl } = this;
    const program = gl.createProgram();
    const sources = name === "points" ? [POINTS_VERTEX, POINTS_FRAGMENT] : [FULLSCREEN_VERTEX, sceneFragment(name)];
    sources.forEach((source, index) => {
      const shader = gl.createShader(index ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    });
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      console.error(`Background "${name}" did not compile`, gl.getProgramInfoLog(program));
    }
    const at = Object.fromEntries(UNIFORMS.map((key) => [key, gl.getUniformLocation(program, key)])) as Program["at"];
    const made = { program, at };
    this.programs.set(name, made);
    return made;
  }
}
