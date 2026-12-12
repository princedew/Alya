"use client";

import { useEffect, useRef } from "react";

export default function ParticleWave() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let cleanup = () => {};

    import("three").then((THREE) => {
      if (disposed) return;
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
      } catch {
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.7));
      renderer.setClearColor(0x000000, 0);
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
      camera.position.set(0, 4.4, 11);
      camera.lookAt(0, -0.1, 0);

      const columns = 132;
      const rows = 58;
      const positions = new Float32Array(columns * rows * 3);
      let offset = 0;
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          positions[offset++] = (column / (columns - 1) - 0.5) * 15.5;
          positions[offset++] = 0;
          positions[offset++] = (row / (rows - 1) - 0.5) * 8.5;
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));

      const uniforms = {
        uTime: { value: 0 },
        uPointer: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 1.7) },
      };
      const material = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `
          uniform float uTime;
          uniform float uPointer;
          uniform float uPixelRatio;
          varying float vLight;
          varying float vEdge;
          void main() {
            vec3 p = position;
            float phase = p.x * 0.78 + p.z * 0.48;
            float wave = sin(phase - uTime * 0.38) * 0.47;
            wave += sin(p.x * 1.38 - p.z * 0.8 + uTime * 0.31) * 0.19;
            wave += sin(p.z * 1.2 + uTime * 0.27) * 0.15;
            p.y = wave + sin(p.x * 0.35 + uPointer) * 0.10;
            vLight = 0.55 + 0.45 * sin(phase * 0.65 - uTime * 0.4);
            vEdge = (1.0 - smoothstep(4.4, 8.0, abs(p.x))) * (1.0 - smoothstep(2.0, 5.0, abs(p.z)));
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = min(10.0, (3.4 + 3.0 * vLight) * uPixelRatio * (11.0 / -mv.z));
          }
        `,
        fragmentShader: `
          varying float vLight;
          varying float vEdge;
          void main() {
            float d = length(gl_PointCoord - 0.5) * 2.0;
            float core = 1.0 - smoothstep(0.05, 0.24, d);
            float halo = (1.0 - smoothstep(0.12, 1.0, d)) * 0.24;
            vec3 violet = vec3(0.31, 0.26, 0.88);
            vec3 pearl = vec3(0.91, 0.91, 1.0);
            vec3 color = mix(violet, pearl, pow(vLight, 2.1));
            gl_FragColor = vec4(color, (core * 0.72 + halo) * vEdge * (0.38 + 0.62 * vLight));
          }
        `,
      });
      const points = new THREE.Points(geometry, material);
      scene.add(points);

      const resize = () => {
        const width = host.clientWidth;
        const height = host.clientHeight;
        if (!width || !height) return;
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height, false);
        renderer.render(scene, camera);
      };
      const observer = new ResizeObserver(resize);
      observer.observe(host);
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const clock = new THREE.Clock();
      let frame = 0;
      const animate = () => {
        if (!document.hidden) {
          uniforms.uTime.value = clock.getElapsedTime();
          renderer.render(scene, camera);
        }
        frame = requestAnimationFrame(animate);
      };
      resize();
      if (!reducedMotion) frame = requestAnimationFrame(animate);
      cleanup = () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
        geometry.dispose();
        material.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    });

    return () => { disposed = true; cleanup(); };
  }, []);

  return <div className="landing-wave" ref={hostRef} aria-hidden="true" />;
}
