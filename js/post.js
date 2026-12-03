/* post.js — optional tilt-shift: render to a target, then a 2-pass variable blur (cheap, 9 taps each). */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;

  const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const FRAG = (final) => `
    uniform sampler2D tDiffuse; uniform vec2 dir; uniform float focus; uniform float band; uniform float strength;
    varying vec2 vUv;
    void main(){
      float amt = smoothstep(band, 1.0, abs(vUv.y - focus) * 2.0);
      vec2 o = dir * strength * amt;
      vec3 c = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
      c += (texture2D(tDiffuse, vUv + o * 1.3846153846).rgb + texture2D(tDiffuse, vUv - o * 1.3846153846).rgb) * 0.3162162162;
      c += (texture2D(tDiffuse, vUv + o * 3.2307692308).rgb + texture2D(tDiffuse, vUv - o * 3.2307692308).rgb) * 0.0702702703;
      gl_FragColor = vec4(c, 1.0);
      ${final ? '#include <colorspace_fragment>' : ''}
    }`;

  V.TiltShift = class {
    constructor(renderer) {
      this.renderer = renderer; this.enabled = false;
      const opts = { type: T.HalfFloatType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter };
      this.rtScene = new T.WebGLRenderTarget(4, 4, Object.assign({}, opts, { depthBuffer: true, samples: 4 }));
      this.rtBlur = new T.WebGLRenderTarget(4, 4, opts);
      const mk = (final) => new T.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG(final), depthTest: false, depthWrite: false, toneMapped: false,
        uniforms: { tDiffuse: { value: null }, dir: { value: new T.Vector2() }, focus: { value: 0.5 }, band: { value: 0.24 }, strength: { value: 2.4 } },
      });
      this.matH = mk(false); this.matV = mk(true);
      this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.matH); this.quad.frustumCulled = false;
      this.scene = new T.Scene(); this.scene.add(this.quad);
      this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    }
    setSize(w, h) { this.rtScene.setSize(w, h); this.rtBlur.setSize(w, h); this.w = w; this.h = h; }
    render(scene, camera) {
      const r = this.renderer;
      r.setRenderTarget(this.rtScene); r.clear(); r.render(scene, camera);
      const scale = this.h / 900; // keep the blur look constant across resolutions
      this.matH.uniforms.tDiffuse.value = this.rtScene.texture; this.matH.uniforms.dir.value.set(1 / this.w, 0); this.matH.uniforms.strength.value = 4.2 * scale;
      this.quad.material = this.matH; r.setRenderTarget(this.rtBlur); r.render(this.scene, this.cam);
      this.matV.uniforms.tDiffuse.value = this.rtBlur.texture; this.matV.uniforms.dir.value.set(0, 1 / this.h); this.matV.uniforms.strength.value = 4.2 * scale;
      this.quad.material = this.matV; r.setRenderTarget(null); r.render(this.scene, this.cam);
    }
  };
})();
