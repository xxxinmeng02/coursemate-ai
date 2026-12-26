"use client";

import Link from "next/link";
import { PointerEvent, useEffect, useRef } from "react";
import { getState } from "./store";

export type RingCard = { key: string; title: string; note: string; label?: string; progress?: number } & ({ href: string } | { onClick: () => void });

const COLORS = ["92,70,230", "232,64,140", "255,122,70", "40,140,220", "30,160,140", "190,60,200"];
const TURN = Math.PI * 2;

/** Cards standing in a circle. Drag to turn it; a card that gets the focus comes to the front. */
export function Ring({ cards, label }: { cards: RingCard[]; label: string }) {
  const area = useRef<HTMLDivElement>(null);
  const motion = useRef({ angle: 0.22, speed: 0, target: null as number | null, held: null as number | null, moved: 0, rest: false });

  useEffect(() => {
    const box = area.current!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = performance.now();
    const place = (now: number) => {
      frame = requestAnimationFrame(place);
      const seconds = Math.min(0.1, (now - last) / 1000);
      last = now;
      const state = motion.current;
      if (state.target !== null) {
        state.angle += (state.target - state.angle) * (reduced.matches ? 1 : Math.min(1, seconds * 6));
      } else if (state.held === null) {
        state.speed *= 0.95;
        state.angle += state.speed + (state.rest || reduced.matches ? 0 : seconds * 0.1 * getState().settings.motion);
      }
      const radius = Math.min(470, Math.max(230, box.clientWidth * 0.36));
      const items = box.querySelectorAll<HTMLElement>(".ring-card");
      items.forEach((card, index) => {
        const angle = state.angle + (index * TURN) / items.length;
        const depth = Math.cos(angle);
        card.style.transform = `translate3d(${Math.sin(angle) * radius * 1.12}px,${Math.sin(angle * 2 + 1) * 12 - depth * 8}px,${(depth - 1) * radius * 0.9}px) rotateY(${Math.sin(angle) * 34}deg) rotateZ(${Math.sin(angle) * -3}deg)`;
        card.style.opacity = String(Math.max(0.12, Math.min(1, 0.62 + depth * 0.8)));
        card.style.zIndex = String(Math.round(depth * 50 + 50));
        card.style.pointerEvents = depth > -0.1 ? "auto" : "none";
      });
    };
    frame = requestAnimationFrame(place);
    return () => cancelAnimationFrame(frame);
  }, [cards.length]);

  function bringForward(index: number) {
    const state = motion.current;
    const wanted = -(index * TURN) / cards.length;
    state.target = wanted + Math.round((state.angle - wanted) / TURN) * TURN; // The short way round.
  }

  function drag(event: PointerEvent) {
    const state = motion.current;
    if (state.held === null) return;
    const distance = event.clientX - state.held;
    state.held = event.clientX;
    state.moved += Math.abs(distance);
    state.speed = distance * 0.005;
    state.angle += state.speed;
  }

  const release = () => { motion.current.held = null; };
  return (
    <section ref={area} className="card-ring" aria-label={label}
      onPointerDown={(event) => Object.assign(motion.current, { held: event.clientX, moved: 0, target: null })}
      onPointerMove={drag} onPointerUp={release} onPointerCancel={release}
      onPointerEnter={() => { motion.current.rest = true; }}
      onPointerLeave={() => { motion.current.rest = false; release(); }}
      onBlur={() => { motion.current.target = null; }}
      onClickCapture={(event) => { if (motion.current.moved > 8) { event.preventDefault(); event.stopPropagation(); } }}>
      <div className="ring-center">{cards.map((card, index) => {
        const inside = <><strong>{card.title}</strong><small>{card.note}</small>{card.progress !== undefined && <i style={{ width: `${card.progress * 100}%` }} />}</>;
        const shared = {
          className: "ring-card", "aria-label": card.label, style: { "--card": COLORS[index % COLORS.length] } as React.CSSProperties,
          onFocus: (event: React.FocusEvent) => { if (event.target.matches(":focus-visible")) bringForward(index); },
        };
        return "href" in card
          ? <Link key={card.key} href={card.href} draggable={false} {...shared}>{inside}</Link>
          : <button key={card.key} type="button" onClick={card.onClick} {...shared}>{inside}</button>;
      })}</div>
    </section>
  );
}
