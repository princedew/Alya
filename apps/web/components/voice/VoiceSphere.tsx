"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

export type SphereMode = "idle" | "listening" | "processing" | "responding";

const vertexShader = `
  uniform float uTime;
  uniform float uMotion;
  uniform float uAudio;
  uniform float uState;
  varying vec3 vNormal;
  varying vec3 vPosition;
  varying float vNoise;

  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod289(i);
    vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0))
      + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
  }

  void main() {
    float t = uTime * (0.19 + uState * 0.09);
    float broad = snoise(normal * 1.65 + vec3(t, t * 0.7, -t * 0.55));
    float detail = snoise(normal * 3.4 + vec3(-t * 0.8, t * 1.2, t));
    float ripple = snoise(normal * 5.0 + vec3(t * 1.8, -t, t * 1.3));
    float displacement = uMotion * ((broad * 0.085 + detail * 0.027) * (1.0 + uState * 0.12)
      + uAudio * (broad * 0.19 + ripple * 0.09));
    vec3 transformed = position + normal * displacement;
    transformed.y += uMotion * sin(uTime * 0.42) * 0.025;
    vNormal = normalize(normalMatrix * normal);
    vPosition = transformed;
    vNoise = broad * 0.5 + detail * 0.25;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
  }
`;

const fragmentShader = `
  uniform float uTime;
  uniform float uAudio;
  uniform float uState;
  varying vec3 vNormal;
  varying vec3 vPosition;
  varying float vNoise;

  void main() {
    vec3 normal = normalize(vNormal);
    vec3 viewDirection = normalize(vec3(0.1, 0.0, 1.0));
    float fresnel = pow(1.0 - abs(dot(normal, viewDirection)), 2.25);
    float swirl = sin(vPosition.y * 4.3 + vNoise * 3.1 + uTime * 0.18);
    float wash = smoothstep(-1.2, 1.2, vPosition.x * 0.95 + swirl * 0.48);
    vec3 lavender = vec3(0.42, 0.35, 0.78);
    vec3 cyan = vec3(0.22, 0.64, 0.77);
    vec3 blue = vec3(0.16, 0.32, 0.68);
    vec3 color = mix(lavender, cyan, wash);
    color = mix(color, blue, smoothstep(0.05, 0.9, -vPosition.y) * 0.55);
    float innerLight = smoothstep(-0.8, 0.9, vPosition.y + vNoise * 0.45);
    color += vec3(0.13, 0.15, 0.22) * innerLight;
    color += vec3(0.4, 0.5, 0.64) * fresnel;
    float highlight = pow(max(dot(normal, normalize(vec3(-0.55, 0.75, 1.0))), 0.0), 12.0);
    color += vec3(0.8, 0.95, 1.0) * highlight * 0.24;
    color += uAudio * vec3(0.07, 0.14, 0.18);
    gl_FragColor = vec4(color, 0.78 + fresnel * 0.2);
  }
`;

const modeValue: Record<SphereMode, number> = { idle: 0, listening: 1, processing: 2, responding: 3 };

export default function VoiceSphere({ mode = "idle", audioTrack, className = "" }: {
  mode?: SphereMode;
  audioTrack?: MediaStreamTrack | null;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode);
  const analyserRef = useRef<AnalyserNode | null>(null);
  useEffect(() => { modeRef.current = mode; }, [mode]);

  useEffect(() => {
    if (!audioTrack || audioTrack.readyState !== "live") { analyserRef.current = null; return; }
    const context = new AudioContext();
    const stream = new MediaStream([audioTrack]);
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    analyserRef.current = analyser;
    void context.resume().catch(() => undefined);
    return () => { analyserRef.current = null; source.disconnect(); analyser.disconnect(); void context.close(); };
  }, [audioTrack]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" }); }
    catch { return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 10);
    camera.position.z = 4.1;
    const geometry = new THREE.SphereGeometry(1, 128, 96);
    const material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uMotion: { value: 1 }, uAudio: { value: 0 }, uState: { value: 0 } },
    });
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const clock = new THREE.Clock();
    const samples = new Float32Array(512);
    let frame = 0;
    let disposed = false;
    let state = 0;
    let audio = 0;
    const resize = () => {
      const size = Math.max(1, host.clientWidth);
      renderer.setSize(size, size, false);
      camera.aspect = 1;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();
    const draw = () => {
      if (disposed) return;
      const target = modeValue[modeRef.current];
      state += (target - state) * 0.045;
      let level = 0;
      if (modeRef.current === "listening" && analyserRef.current) {
        analyserRef.current.getFloatTimeDomainData(samples);
        let sum = 0;
        for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
        level = Math.min(1, Math.sqrt(sum / samples.length) * 7);
      }
      audio += (level - audio) * 0.18;
      material.uniforms.uTime.value = clock.getElapsedTime();
      material.uniforms.uMotion.value = motion.matches ? 0 : 1;
      material.uniforms.uAudio.value = audio;
      material.uniforms.uState.value = state;
      renderer.render(scene, camera);
      if (!motion.matches) frame = requestAnimationFrame(draw);
    };
    const onMotion = () => { cancelAnimationFrame(frame); draw(); };
    motion.addEventListener("change", onMotion);
    draw();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      motion.removeEventListener("change", onMotion);
      observer.disconnect();
      geometry.dispose(); material.dispose(); renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={hostRef} className={`voice-orb ${className}`} role="img" aria-label="A softly moving blue and violet voice sphere" />;
}
