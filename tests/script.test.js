import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The real page, without its <script> tag, so every test starts from what visitors get.
const indexHtml = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../index.html"), "utf8");
const bodyHtml = indexHtml.match(/<body>([\s\S]*)<\/body>/)[1].replace(/<script[\s\S]*?<\/script>/g, "");

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../style.css"), "utf8");

const REVEAL_SELECTOR =
  ".sec-banner, .hero-copy, .hero-card, .about > div:nth-child(2), .impact-item, .work-card, .role, .stack-grid article";

// Minimal IntersectionObserver that tests drive by hand.
class FakeIntersectionObserver {
  static instances = [];

  constructor(callback, options) {
    this.callback = callback;
    this.options = options;
    this.observed = new Set();
    this.unobserved = [];
    FakeIntersectionObserver.instances.push(this);
  }

  observe(el) {
    this.observed.add(el);
  }

  unobserve(el) {
    this.observed.delete(el);
    this.unobserved.push(el);
  }

  fire(entries) {
    this.callback(entries, this);
  }
}

let frames;

// Rebuilds the page, sets up the browser features the script checks for, and runs script.js.
async function loadPage({ reduceMotion = false, intersectionObserver = true, prepare } = {}) {
  document.documentElement.className = "";
  document.body.innerHTML = bodyHtml;
  if (prepare) prepare(document);

  vi.stubGlobal("matchMedia", vi.fn((query) => ({ matches: reduceMotion, media: query })));
  if (intersectionObserver) vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (cb) => frames.push(cb));
  vi.spyOn(performance, "now").mockReturnValue(1000);

  vi.resetModules();
  await import("../script.js");
  return { revealObserver: FakeIntersectionObserver.instances[0], counterObserver: FakeIntersectionObserver.instances[1] };
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const counter = (count) => $(`.counter[data-count="${count}"]`);
const runFrame = (time) => frames.shift()(time);

beforeEach(() => {
  FakeIntersectionObserver.instances = [];
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("reveal on scroll", () => {
  it("marks the sections and reveals each one once it scrolls into view", async () => {
    const { revealObserver } = await loadPage();
    const targets = $$(REVEAL_SELECTOR);

    expect(targets.length).toBeGreaterThan(10);
    expect(targets.every((el) => el.classList.contains("reveal"))).toBe(true);
    expect(document.documentElement.classList.contains("motion-ready")).toBe(true);
    expect(revealObserver.options).toEqual({ threshold: 0.14, rootMargin: "0px 0px -28px 0px" });
    expect(revealObserver.observed.size).toBe(targets.length);
    expect(targets.some((el) => el.classList.contains("is-visible"))).toBe(false);

    const [first, second] = targets;
    revealObserver.fire([
      { isIntersecting: false, target: first },
      { isIntersecting: true, target: second },
    ]);

    expect(first.classList.contains("is-visible")).toBe(false);
    expect(second.classList.contains("is-visible")).toBe(true);
    expect(revealObserver.unobserved).toEqual([second]);
    expect(revealObserver.observed.has(first)).toBe(true);
  });

  it("shows everything at once when the visitor prefers reduced motion", async () => {
    await loadPage({ reduceMotion: true });
    const targets = $$(REVEAL_SELECTOR);

    expect(window.matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    expect(targets.every((el) => el.classList.contains("reveal") && el.classList.contains("is-visible"))).toBe(true);
    expect(document.documentElement.classList.contains("motion-ready")).toBe(false);
    expect(FakeIntersectionObserver.instances).toHaveLength(0);
  });

  it("shows everything at once in browsers without IntersectionObserver", async () => {
    await loadPage({ intersectionObserver: false });

    expect("IntersectionObserver" in window).toBe(false);
    expect($$(REVEAL_SELECTOR).every((el) => el.classList.contains("is-visible"))).toBe(true);
    expect(document.documentElement.classList.contains("motion-ready")).toBe(false);
  });
});

describe("impact counters", () => {
  it("shows the final figures straight away with reduced motion", async () => {
    await loadPage({ reduceMotion: true });

    expect(counter("3").textContent).toBe("3×");
    expect(counter("60").textContent).toBe("60%");
    expect(counter("50000").textContent).toBe("50,000");
    expect(counter("2000").textContent).toBe("2,000+");
    expect($$(".counter").every((el) => el.dataset.animated === "true")).toBe(true);
    expect(frames).toHaveLength(0);
  });

  it("counts up with an ease-out curve when a counter comes into view", async () => {
    const { counterObserver } = await loadPage();
    const big = counter("50000");

    expect(counterObserver.options).toEqual({ threshold: 0.6 });
    expect(counterObserver.observed.size).toBe($$(".counter[data-count]").length);

    counterObserver.fire([{ isIntersecting: false, target: big }]);
    expect(frames).toHaveLength(0);
    expect(big.dataset.animated).toBeUndefined();

    counterObserver.fire([{ isIntersecting: true, target: big }]);
    expect(counterObserver.unobserved).toEqual([big]);
    expect(frames).toHaveLength(1);

    runFrame(1000 + 475); // halfway in time, 87.5% of the way in value
    expect(big.textContent).toBe("43,750");
    expect(frames).toHaveLength(1);

    runFrame(1000 + 2000); // past the end: clamps to the target and stops
    expect(big.textContent).toBe("50,000");
    expect(frames).toHaveLength(0);

    // A second sighting does not restart the animation.
    counterObserver.fire([{ isIntersecting: true, target: big }]);
    expect(frames).toHaveLength(0);
    expect(big.textContent).toBe("50,000");
  });

  it("animates every counter on load when IntersectionObserver is missing", async () => {
    await loadPage({ intersectionObserver: false });

    expect(frames).toHaveLength(4);
    while (frames.length) runFrame(1000 + 950);
    expect(counter("3").textContent).toBe("3×");
    expect(counter("60").textContent).toBe("60%");
    expect(counter("50000").textContent).toBe("50,000");
    expect(counter("2000").textContent).toBe("2,000+");
  });

  it("writes a counter with a prefix and a non-numeric target without animating it", async () => {
    await loadPage({
      intersectionObserver: false,
      prepare: (doc) => {
        const extra = doc.createElement("span");
        extra.className = "counter";
        extra.dataset.count = "lots";
        extra.dataset.prefix = "~";
        doc.body.append(extra);
      },
    });

    expect(counter("lots").textContent).toBe("~NaN");
    expect(frames).toHaveLength(4); // only the page's own four counters animate
  });
});

describe("typewriter", () => {
  const typewriter = () => $(".typewriter");

  it("deletes the first phrase and types the next one from the page", async () => {
    await loadPage();
    const el = typewriter();
    expect(el.textContent).toBe("GenAI, RAG, Agents");

    vi.advanceTimersByTime(2399);
    expect(el.textContent).toBe("GenAI, RAG, Agents");
    vi.advanceTimersByTime(1);
    expect(el.textContent).toBe("GenAI, RAG, Agent");
    vi.advanceTimersByTime(38);
    expect(el.textContent).toBe("GenAI, RAG, Agen");
    vi.advanceTimersByTime(38 * 16);
    expect(el.textContent).toBe("");

    vi.advanceTimersByTime(359);
    expect(el.textContent).toBe("");
    vi.advanceTimersByTime(1);
    expect(el.textContent).toBe("J");
    vi.advanceTimersByTime(62 * 23);
    expect(el.textContent).toBe("Java, Spring Boot, Kafka");

    vi.advanceTimersByTime(2099);
    expect(el.textContent).toBe("Java, Spring Boot, Kafka");
    vi.advanceTimersByTime(1);
    expect(el.textContent).toBe("Java, Spring Boot, Kafk");
  });

  it("wraps around to the first phrase after the last one", async () => {
    await loadPage({ prepare: (doc) => doc.querySelector(".typewriter").setAttribute("data-phrases", "ab|c") });
    const el = typewriter();
    const seen = [];
    const step = (ms) => {
      vi.advanceTimersByTime(ms);
      seen.push(el.textContent);
    };

    step(2400); // delete "ab" -> "a"
    step(38); // -> "", switch to "c"
    step(360); // type "c", phrase complete
    step(2100); // delete -> "", wrap to "ab"
    step(360); // "a"
    step(62); // "ab", phrase complete
    step(2100); // "a"

    expect(seen).toEqual(["a", "", "c", "", "a", "ab", "a"]);
  });

  it("stays still with reduced motion", async () => {
    await loadPage({ reduceMotion: true });
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10000);
    expect(typewriter().textContent).toBe("GenAI, RAG, Agents");
  });

  it("does nothing when the page has no typewriter", async () => {
    await loadPage({ prepare: (doc) => doc.querySelector(".typewriter").remove() });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["a single phrase", (el) => el.setAttribute("data-phrases", "only one|")],
    ["no phrases at all", (el) => el.removeAttribute("data-phrases")],
  ])("does not animate with %s", async (_label, change) => {
    await loadPage({ prepare: (doc) => change(doc.querySelector(".typewriter")) });
    expect(vi.getTimerCount()).toBe(0);
    expect(typewriter().textContent).toBe("GenAI, RAG, Agents");
  });
});

describe("style.css", () => {
  // The last value wins, as in the browser: the dark theme follows the older light one.
  const last = (pattern) => [...css.matchAll(pattern)].at(-1)[1].trim();
  const hex = (value) => (value.startsWith("var(") ? last(new RegExp(`${value.slice(4, -1)}:(#[0-9a-f]{6})`, "gi")) : value);
  const luminance = (color) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
  };

  it("keeps the main buttons readable", () => {
    const text = hex(last(/(?:^|})\.primary\{(?:[^}]*;)?color:([^;}]+)/gm));
    const background = hex(last(/(?:^|})\.primary\{(?:[^}]*;)?background:([^;}]+)/gm));
    const hover = hex(last(/\.primary:hover\{(?:[^}]*;)?background:([^;}]+)/g));

    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(text, hover)).toBeGreaterThanOrEqual(4.5);
  });

  it("hides no entry of the contents list on a phone", () => {
    document.body.innerHTML = bodyHtml;
    const hidden = [...css.matchAll(/([^{}]+)\{[^{}]*display:none/g)].map((rule) => rule[1].trim());

    expect(hidden.some((selector) => selector.includes("nav a"))).toBe(true);
    for (const selector of hidden) expect($$(selector).filter((el) => el.closest(".toc"))).toEqual([]);
  });
});
