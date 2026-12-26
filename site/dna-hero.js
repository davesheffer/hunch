/* The homepage's living Project DNA: one cloud of points, drawn with plain WebGL.
   Scroll carries the same sculpture between the poses below, and the last pose
   gathers it into the Hunch mark. Decisions travel through the strands as soft
   pulses and flare where they cross a mapped gene band. Behind it, thin wisps of the
   same dust twist like smoke. Decorative: aria-hidden,
   no pointer events, still under reduced motion. Without WebGL the page keeps its
   green gradient. */
(() => {
  const canvas = document.getElementById("dna");
  const gl = canvas && canvas.getContext("webgl", { alpha: true, antialias: false });
  if (!gl) return;

  const root = document.documentElement;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const small = innerWidth < 900;
  const side = root.dir === "rtl" ? -1 : 1; // right-to-left pages mirror the composition

  // Green Hunch family only (con_009f720549).
  const PALETTE = { deep: "#07452b", mid: "#1d8a59", leaf: "#4ddb92", mint: "#86f2b9", light: "#cfffe5" };
  const vec = (hex) => `vec3(${[1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(",")})`;

  // Per section: x, y, scale, tilt, how much of the mark, strength.
  const POSES = small
    ? { hero: [.3, .3, .9, -.6, 0, 1], moment: [0, 0, 1.2, -1, 0, .28], shared: [-.4, 0, 1, -.3, 0, .32], friend: [.5, 0, 1, .3, 0, .36], guide: [-.4, 0, 1, -.3, 0, .32], enforcer: [.5, 0, 1, .5, 0, .32], signoff: [-.4, 0, 1, .1, 0, .28], speed: [.2, 0, 1.2, 1.2, 0, .28], end: [0, .46, .42, 0, 1, 1] }
    : { hero: [.54, 0, 1.3, -.5, 0, 1], moment: [.1, .1, 1.7, -1.25, 0, .42], shared: [-.58, 0, 1.25, -.42, 0, .95], friend: [.56, 0, 1.3, .32, 0, .95], guide: [-.58, 0, 1.35, -.28, 0, .95], enforcer: [.56, 0, 1.6, .6, 0, .95], signoff: [-.6, 0, 1.1, .05, 0, 1], speed: [0, -.05, 2.1, 1.5, 0, .3], end: [0, .42, .62, 0, 1, 1] };
  const stops = [...document.querySelectorAll("[data-pose]")];

  const VERTEX = `attribute vec4 a;attribute vec4 b;
uniform float T,A,D,F,M,G,W,E;uniform vec4 P;uniform vec2 Q,V;varying vec4 vColor;
mat2 turn(float x){float s=sin(x),c=cos(x);return mat2(c,-s,s,c);}
float pulse(float t,float at){float d=mod(at-t,16.);return exp(-d*1.25)*smoothstep(0.,.12,d)+smoothstep(15.6,16.,d)*.5;}
void main(){
  float t=a.x,kind=a.w,spin=T*.15,lit=0.,angle=t*2.15+spin+W*1.2;vec3 p;
  if(kind<1.5){
    float q=angle+kind*3.14159;vec3 o=vec3(cos(q),0.,sin(q)),e=vec3(-sin(q),.46,cos(q)),n=normalize(cross(o,e));
    p=o*1.06+vec3(0.,t,0.)+(o*cos(a.y)+n*sin(a.y))*a.z;
  }else if(kind<2.5){
    p=vec3(cos(angle),0.,sin(angle))*mix(-1.,1.,a.y)+vec3(b.x*.035,t+b.y*.03,b.z*.035);
  }else if(kind<3.5)p=a.xyz+vec3(sin(T*.1+b.x*9.),cos(T*.08+b.y*9.),0.)*.25;
  else{
    // Smoke: ribbons of dust that fold as they drift.
    float x=a.x,f=a.y,s=T*.05;
    float wave=sin(x*.42+f*2.1+s*2.3)*1.15+sin(x*.9-f*1.3-s*3.1)*.55+sin(x*1.9+f*.7+s*4.3)*.2;
    float twist=sin(x*.55+f*1.7-s*2.7)*.75+sin(x*1.25+f+s*1.9)*.4;
    float y=mod(f*2.6+T*.045+W*.5+6.5,13.)-6.5;
    p=vec3(x+sin(y+s*3.+a.z*2.)*.6,y+wave+a.z*twist,-2.2+a.z*.9);
  }
  float g=0.;
  if(kind<2.5){
    float gene=smoothstep(.62,.8,sin(t*1.9+1.)*.5+.5)*(.55+.45*step(.35,fract(t*3.4)));
    float run=T*.42+kind*2.6;float thought=pulse(t,run)+pulse(t,run+5.3)*.8+pulse(t,run+10.7)*.9;
    lit=gene*.42+thought*(.62+gene*.9);
    p.xz*=1.+.03*sin(T*.7+t*2.);
    g=smoothstep(0.,1.,clamp(M*1.6-b.w*.6,0.,1.));vec3 m;float u=b.x*3.14159;
    if(kind<.5||(kind>1.5&&b.z>0.)){float s=sqrt(1.-b.y*b.y);m=vec3(s*cos(u+spin*2.),b.y,s*sin(u+spin*2.))*1.02;}
    else{float y=u+spin,r=2.05+(.045+.05*abs(b.z))*b.y;m=vec3(cos(y)*r,sin(y)*r,b.z*.1);}
    p=mix(p,m,g);lit=mix(lit,.1,g);
    p.xy=turn(P.w*(1.-M))*p.xy;p.yz=turn(.18*(1.-M)+Q.y*.1)*p.yz;p.xz=turn(Q.x*.18)*p.xz;p*=P.z;
  }
  float z=7.5-p.z;vec2 s=p.xy*2.05/z;s.x/=A;
  if(kind<2.5){
    s+=P.xy;
    // The cursor parts nearby points: a soft bloom, a sideways drift, then they ease back.
    vec2 d=s-Q;d.x*=A;float near=exp(-dot(d,d)*9.)*E*(1.-M);vec2 away=normalize(d+.0001);
    vec2 drift=away*(.055+.075*b.w)+vec2(-away.y,away.x)*.07*b.z+V*(.25+.5*b.w);
    s+=drift*vec2(1./A,1.)*near;lit+=near*.35;
  }
  float blur=clamp(abs(p.z-.55)*.42,0.,1.6),depth=smoothstep(-1.9,1.7,p.z/max(P.z,.4));
  gl_Position=vec4(s,0.,1.);
  gl_PointSize=min((1.15+b.w*1.35)*(1.+blur*1.9)*7.5/z*D,16.*D);
  vec3 color=mix(mix(${vec(PALETTE.deep)},${vec(PALETTE.mid)},smoothstep(0.,.45,depth)),${vec(PALETTE.leaf)},smoothstep(.4,1.,depth));
  color=mix(color,${vec(PALETTE.mint)},clamp(lit,0.,1.)*.7);color=mix(color,${vec(PALETTE.light)},clamp(lit-.35,0.,1.)*.8);
  float alpha=(.2+.68*depth)*(1.+lit*.6)/(1.+blur*2.7);
  alpha=kind>2.5?.16+.2*b.w:alpha*F*(1.-M*.5);
  vColor=vec4(color,alpha*(1.+G*(.5+lit*1.4)));
  if(kind>3.5){
    float edge=smoothstep(9.5,6.,abs(p.x))*smoothstep(6.4,4.6,abs(p.y));
    float thread=.45+.55*sin(a.z*9.+a.x*.8+a.y*3.+T*.2);
    gl_PointSize=(1.+b.w*1.3)*D;
    vColor=vec4(mix(${vec(PALETTE.mid)},${vec(PALETTE.leaf)},b.w*.8),(.2+.45*b.w*b.w)*(.35+.65*thread*thread)*exp(-a.z*a.z*1.1)*edge);
  }
}`;
  const FRAGMENT = `precision mediump float;varying vec4 vColor;
void main(){float d=length(gl_PointCoord-.5)*2.,a=smoothstep(1.,.25,d)*vColor.a;gl_FragColor=vec4(vColor.rgb*a,a*.35);}`;

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);

  // a = place on the strand (or in space) and kind: 0 and 1 strands, 2 base pairs, 3 dust,
  // 4 smoke. b = randomness.
  const SMOKE = small ? 16000 : 60000, COUNT = SMOKE + (small ? 38000 : 64000), LENGTH = 7, data = new Float32Array(COUNT * 8), rnd = Math.random;
  for (let i = 0; i < COUNT; i++) {
    const at = i * 8;
    if (i < SMOKE) { // first, so it is drawn behind the strands
      data.set([(rnd() * 2 - 1) * 9.5, Math.floor(rnd() * 5), (rnd() + rnd() + rnd() - 1.5) * 1.6, 4, 0, 0, 0, rnd()], at);
      continue;
    }
    const u = rnd(), kind = u < .4 ? 0 : u < .8 ? 1 : u < .985 ? 2 : 3;
    let t = (rnd() * 2 - 1) * LENGTH;
    if (kind < 2) {
      if (rnd() < .74) t = Math.round(t * 15) / 15 + (rnd() - .5) * .014; // ribs
      data.set([t, rnd() * 6.2832, .25 * (rnd() < .85 ? 1 : Math.sqrt(rnd())), kind], at);
    } else if (kind === 2) {
      let y = rnd();
      if (Math.abs(y - .5) < .035) y = rnd() * .42; // the gap between paired bases
      data.set([Math.round(t * 4.2) / 4.2, y, 0, kind], at);
    } else data.set([(rnd() * 2 - 1) * 9, (rnd() * 2 - 1) * 5, (rnd() * 2 - 1) * 3, kind], at);
    data.set([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1, rnd()], at + 4);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  for (const [name, offset] of [["a", 0], ["b", 16]]) {
    const place = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, 4, gl.FLOAT, false, 32, offset);
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  const uniform = {};
  for (const name of "TADFMGWEPQV") uniform[name] = gl.getUniformLocation(program, name);

  let away = false, dpr = 1, pose = null, time = 6, last = 0, handle = 0, flare = 0, turned = 0, lost = false;
  const mouse = { x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0, energy: 0, seen: false };

  // A page with one opening picture keeps this pose and lets it scroll away.
  const held = POSES[canvas.dataset.hold];
  const target = () => {
    if (held) return held;
    const middle = innerHeight / 2;
    const centers = stops.map((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2 - middle; });
    const next = centers.findIndex((v) => v > 0);
    if (next < 0) return POSES.end;
    if (next === 0) return POSES.hero;
    let f = -centers[next - 1] / (centers[next] - centers[next - 1]);
    f = Math.min(1, Math.max(0, (f - .18) / .64));
    f = f * f * (3 - 2 * f);
    const from = POSES[stops[next - 1].dataset.pose], to = POSES[stops[next].dataset.pose];
    return from.map((v, i) => v + (to[i] - v) * f);
  };

  function draw(dt, settle) {
    if (lost) return;
    const goal = target(), ease = (rate) => (settle ? 1 : Math.min(1, dt * rate));
    pose = pose ? pose.map((v, i) => v + (goal[i] - v) * ease(5)) : [...goal];
    turned += (scrollY / innerHeight - turned) * ease(4);
    const px = mouse.x, py = mouse.y;
    mouse.x += (mouse.tx - mouse.x) * ease(9); mouse.y += (mouse.ty - mouse.y) * ease(9);
    if (dt > 0) {
      const k = Math.min(1, dt * 6), vx = (mouse.x - px) / dt * .12, vy = (mouse.y - py) / dt * .12;
      mouse.vx += (vx - mouse.vx) * k; mouse.vy += (vy - mouse.vy) * k;
      const speed = Math.min(1, Math.hypot(mouse.vx, mouse.vy) * 5);
      const wanted = mouse.seen ? .45 + .55 * speed : 0;
      mouse.energy += (wanted - mouse.energy) * Math.min(1, dt * (wanted > mouse.energy ? 5 : 1.6));
    }
    const cap = (v) => Math.max(-.16, Math.min(.16, v));
    flare = Math.max(0, flare - dt * .55);
    time += dt;
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(uniform.T, time);
    gl.uniform1f(uniform.A, canvas.width / canvas.height);
    gl.uniform1f(uniform.D, dpr);
    gl.uniform1f(uniform.F, pose[5]);
    gl.uniform1f(uniform.M, pose[4]);
    gl.uniform1f(uniform.G, flare);
    gl.uniform1f(uniform.W, turned);
    gl.uniform1f(uniform.E, mouse.energy);
    gl.uniform4f(uniform.P, pose[0] * side, pose[1], pose[2], pose[3] * side);
    gl.uniform2f(uniform.Q, mouse.x, mouse.y);
    gl.uniform2f(uniform.V, cap(mouse.vx), cap(mouse.vy));
    gl.drawArrays(gl.POINTS, 0, COUNT);
  }
  const frame = (now) => {
    draw(last ? Math.min(.05, (now - last) / 1000) : 0);
    last = now;
    handle = document.hidden || lost || away ? 0 : requestAnimationFrame(frame);
  };
  const start = () => {
    if (still) { draw(0, true); return; }
    if (!handle && !document.hidden && !away) { last = 0; handle = requestAnimationFrame(frame); }
  };

  const resize = new ResizeObserver(() => {
    dpr = Math.min(devicePixelRatio || 1, small ? 2 : 1.75);
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (still) draw(0, true);
  });
  resize.observe(canvas);
  if (!still) addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    mouse.tx = event.clientX / innerWidth * 2 - 1;
    mouse.ty = 1 - event.clientY / innerHeight * 2;
    if (!mouse.seen) { mouse.seen = true; mouse.x = mouse.tx; mouse.y = mouse.ty; }
  }, { passive: true });
  if (still) addEventListener("scroll", () => draw(0, true), { passive: true });
  addEventListener("dna:flare", (event) => { if (!still) flare = event.detail || 1; });
  canvas.addEventListener("webglcontextlost", () => { lost = true; canvas.hidden = true; });
  document.addEventListener("visibilitychange", start);
  if (held) new IntersectionObserver(([entry]) => { away = !entry.isIntersecting; start(); }).observe(canvas);
  root.classList.add("dna-webgl");
  start();
})();
