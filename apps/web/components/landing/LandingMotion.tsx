"use client";

import { useEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

export default function LandingMotion() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    gsap.registerPlugin(ScrollTrigger);
    const context = gsap.context(() => {
      gsap.timeline({ defaults: { ease: "power3.out" } })
        .fromTo('[data-reveal="nav"]', { y: -22, opacity: 0 }, { y: 0, opacity: 1, duration: 0.8 })
        .fromTo('[data-reveal="hero"]', { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.95, stagger: 0.13 }, "-=0.35");
      gsap.utils.toArray<HTMLElement>("[data-scroll-reveal]").forEach((element) => {
        gsap.fromTo(element, { y: 28, opacity: 0 }, { y: 0, opacity: 1, duration: 0.8, ease: "power2.out", scrollTrigger: { trigger: element, start: "top 88%", once: true } });
      });
    });
    return () => context.revert();
  }, []);
  return null;
}
