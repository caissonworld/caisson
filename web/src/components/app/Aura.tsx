"use client";
import { useEffect, useRef } from "react";

/**
 * Bright moving colour field behind a banner (.a-hero), printed over with halftone dots.
 * The colour is pure CSS (only transforms move). The dots are one small WebGL pass: every dot's size follows a slow
 * light that wanders over the banner, so the print seems to breathe. Without WebGL the colour field simply stands alone;
 * with reduced motion the dots are drawn once and stay still; off screen or in a hidden tab nothing is drawn.
 */
const VERT = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
const FRAG = `precision highp float;
uniform vec2 size;uniform float dpr;uniform float t;uniform float cell;
float glow(vec2 q,vec2 c,float r){vec2 d=q-c;return exp(-dot(d,d)/(r*r));}
void main(){
  vec2 px=vec2(gl_FragCoord.x,size.y*dpr-gl_FragCoord.y)/dpr;
  // the screen is turned 45 degrees, like a printed halftone
  mat2 R=mat2(.70711,-.70711,.70711,.70711);
  vec2 g=R*px/cell;
  vec2 mid=(floor(g)+.5)*cell*R;           // centre of this dot, back in page pixels
  float h=size.y;float w=size.x/h;
  vec2 q=mid/h;                            // 0..w across, 0..1 down
  float a=glow(q,vec2(w*(.56+.13*sin(t*.31)),.16+.30*sin(t*.23+1.)),.62)
         +glow(q,vec2(w*(.93+.09*sin(t*.27+2.)),.86+.22*cos(t*.21)),.66)
         +.8*glow(q,vec2(w*(.10+.12*sin(t*.19+4.)),1.06+.14*sin(t*.29)),.46);
  float edge=smoothstep(.0,.5,abs(q.y-.5));
  float tone=clamp(a*(.55+.45*edge),0.,1.);
  float r=.60*sqrt(tone);                  // dot radius in cells; the area follows the tone
  float d=length(fract(g)-.5);
  float aa=.75/(cell*dpr);
  float dot_=smoothstep(r+aa,r-aa,d)*step(.07,r);
  gl_FragColor=vec4(vec3(1.),1.)*dot_*(.30+.45*tone);
}`;

function Halftone() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    const gl = el?.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: "low-power" });
    if (!el || !gl) return;
    const prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(prog, 0, "p");
    gl.vertexAttribPointer(gl.getAttribLocation(prog, "p"), 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const [uSize, uDpr, uT, uCell] = [u("size"), u("dpr"), u("t"), u("cell")];

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, last = 0, clock = 6, seen = true;
    const draw = () => { gl.uniform1f(uT, clock); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    const fit = () => {
      const w = el.clientWidth, h = el.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (!w || !h) return;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      gl.viewport(0, 0, el.width, el.height);
      gl.uniform2f(uSize, w, h);
      gl.uniform1f(uDpr, dpr);
      gl.uniform1f(uCell, w < 700 ? 9 : 12);
      draw();
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 32) return; // 30 frames a second is plenty for something this slow
      clock += Math.min(now - last, 100) / 1000;
      last = now;
      draw();
    };
    const go = () => {
      const run = seen && !document.hidden && !still;
      if (run && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
      if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const io = new IntersectionObserver((es) => { seen = es[0]!.isIntersecting; go(); });
    io.observe(el);
    document.addEventListener("visibilitychange", go);
    fit();
    go();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", go);
      gl.deleteProgram(prog);
    };
  }, []);
  return <canvas ref={ref} />;
}

export function Aura() {
  return <div className="a-aura" aria-hidden="true"><i /><i /><i /><i /><Halftone /></div>;
}
