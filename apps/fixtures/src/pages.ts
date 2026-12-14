export const VARIANTS = ["good", "intentional", "broken", "tall", "unstable", "failure"] as const;
export type Variant = (typeof VARIANTS)[number];

export const VARIANT_DESCRIPTIONS: Record<Variant, string> = {
  good: "Identical to baseline.",
  intentional: "Homepage promo banner text changed (intentional content change).",
  broken: "Mobile call CTA overlaps the contact submit button; required projects CTA removed; desktop hero restyled.",
  tall: "Extra section added to /projects (taller full page).",
  unstable: "Homepage ticker rotates continuously (unstable capture unless masked).",
  failure: "/contact-us returns HTTP 500.",
};

const BASE_CSS = `
@font-face { font-family: "Inter"; src: url("/fonts/inter-latin-400-normal.woff2") format("woff2"); font-weight: 400; font-display: block; }
@font-face { font-family: "Inter"; src: url("/fonts/inter-latin-700-normal.woff2") format("woff2"); font-weight: 700; font-display: block; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: "Inter", sans-serif; color: #1c2b33; background: #f6f7f8; line-height: 1.5; }
a { color: inherit; }
.wrap { max-width: 1120px; margin: 0 auto; padding: 0 20px; }
header.site { background: #12303a; color: #fff; }
header.site .wrap { display: flex; align-items: center; justify-content: space-between; height: 64px; }
.logo { font-weight: 700; letter-spacing: .08em; font-size: 15px; }
nav.primary a { color: #d7e6ea; text-decoration: none; margin-left: 20px; font-size: 14px; }
.promo { background: #e9f2ef; color: #12303a; text-align: center; padding: 10px 16px; font-size: 14px; font-weight: 700; }
.hero { display: grid; grid-template-columns: 1.2fr 1fr; gap: 32px; align-items: center; padding: 56px 0; }
.hero h1 { font-size: 40px; line-height: 1.15; margin: 0 0 12px; }
.hero p { color: #4a5c63; margin: 0 0 20px; }
.btn { display: inline-block; background: #1a7262; color: #fff; text-decoration: none; padding: 12px 22px; border-radius: 8px; font-weight: 700; border: 0; font-size: 15px; font-family: inherit; cursor: pointer; transition: background .3s ease; }
.btn.secondary { background: #fff; color: #12303a; border: 1px solid #c9d4d8; }
.hero-art { width: 100%; height: auto; border-radius: 12px; background: #dbe8e4; display: block; }
.ticker { background: #12303a; color: #fff; font-size: 13px; padding: 8px 0; text-align: center; }
.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; padding: 24px 0 56px; }
.card { background: #fff; border: 1px solid #e1e7ea; border-radius: 12px; padding: 20px; }
.card h3 { margin: 0 0 6px; font-size: 18px; }
.card p { margin: 0; color: #4a5c63; font-size: 14px; }
.section-title { font-size: 28px; margin: 40px 0 8px; }
form.contact { background: #fff; border: 1px solid #e1e7ea; border-radius: 12px; padding: 24px; max-width: 560px; }
form.contact label { display: block; font-size: 13px; font-weight: 700; margin: 12px 0 4px; }
form.contact input, form.contact textarea { width: 100%; padding: 10px 12px; border: 1px solid #c9d4d8; border-radius: 8px; font: inherit; background: #fff; }
form.contact .btn { width: 100%; margin-top: 18px; }
.call-cta { display: none; }
footer.site { background: #12303a; color: #c4d4d9; text-align: center; padding: 28px 0; font-size: 13px; margin-top: 40px; }
@media (max-width: 900px) {
  .hero { grid-template-columns: 1fr; padding: 32px 0; }
  .grid { grid-template-columns: 1fr 1fr; }
}
@media (max-width: 600px) {
  nav.primary a { margin-left: 12px; font-size: 13px; }
  nav.primary a.optional { display: none; }
  .hero h1 { font-size: 30px; }
  .grid { grid-template-columns: 1fr; }
  .call-cta { display: block; text-align: center; background: #d7a12b; color: #12303a; padding: 14px; border-radius: 10px; font-weight: 700; text-decoration: none; margin: 16px 0 0; }
}
`;

const BROKEN_CSS = `
@media (max-width: 600px) {
  /* Regression: CTA pulled up over the submit button */
  .call-cta { position: relative; top: -86px; z-index: 5; box-shadow: 0 6px 18px rgba(0,0,0,.2); }
}
@media (min-width: 1024px) {
  .hero { grid-template-columns: 1fr 1.4fr; padding: 88px 0; }
  .hero h1 { font-size: 52px; color: #8a1c1c; }
}
`;

function layout(variant: Variant, title: string, body: string, extraHead = ""): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Demo Realty (fictional)</title>
<style>${BASE_CSS}${variant === "broken" ? BROKEN_CSS : ""}</style>
${extraHead}
</head>
<body data-variant="${variant}">
<header class="site" data-testid="site-header">
  <div class="wrap">
    <div class="logo">DEMO REALTY</div>
    <nav class="primary" data-testid="primary-nav" aria-label="Primary">
      <a href="/">Home</a><a href="/projects">Projects</a><a class="optional" href="/projects#about">About</a><a href="/contact-us">Contact</a>
    </nav>
  </div>
</header>
${body}
<footer class="site" data-testid="site-footer">Demo Realty is a fictional website used for SB VisualGuard testing. No real business.</footer>
</body>
</html>`;
}

export function homePage(v: Variant): string {
  const promo = v === "intentional" ? "Summer showcase: 12 new waterfront homes now open" : "Spring showcase: 8 new homes now open for viewing";
  const tickerScript =
    v === "unstable"
      ? `<script>(function(){var i=0;var items=["3 homes sold today","New listing in Riverside","Open house this Sunday","Mortgage rates updated"];setInterval(function(){i=(i+1)%items.length;var t=document.querySelector('[data-testid=live-ticker]');if(t)t.textContent=items[i]+" · "+Date.now()%997;},120);})();</script>`
      : "";
  return layout(
    v,
    "Home",
    `<div class="promo" data-testid="promo-banner">${promo}</div>
<div class="ticker" data-testid="live-ticker">Market update: listings refreshed weekly</div>
<main class="wrap">
  <section class="hero" data-testid="hero">
    <div>
      <h1>Find a home that fits the way you live</h1>
      <p>Curated homes, transparent pricing and a team that answers the phone.</p>
      <a class="btn" href="/contact-us" data-testid="hero-cta" data-cta>Book a viewing</a>
      <a class="btn secondary" href="/projects">Browse projects</a>
    </div>
    <img class="hero-art" src="/assets/house.svg" width="560" height="360" alt="Illustration of a house">
  </section>
  <section class="grid" data-testid="features">
    <div class="card"><h3>Verified listings</h3><p>Every listing is checked by our team before it goes live.</p></div>
    <div class="card"><h3>Clear pricing</h3><p>No hidden fees. Full cost breakdown on every home.</p></div>
    <div class="card"><h3>Local experts</h3><p>Advisors who know each neighbourhood street by street.</p></div>
  </section>
</main>
${tickerScript}`,
  );
}

export function contactPage(v: Variant): string {
  return layout(
    v,
    "Contact us",
    `<main class="wrap">
  <h1 class="section-title">Get in touch</h1>
  <p>Tell us what you are looking for and an advisor will call you back.</p>
  <form class="contact" data-testid="contact-form" action="#" onsubmit="return false">
    <label for="name">Your name</label><input id="name" name="name" autocomplete="off" placeholder="Your name">
    <label for="email">Email address</label><input id="email" name="email" type="email" autocomplete="off" placeholder="Email address">
    <label for="phone">Phone number</label><input id="phone" name="phone" autocomplete="off" placeholder="Phone number">
    <label for="message">Message</label><textarea id="message" name="message" rows="3" placeholder="What are you looking for?"></textarea>
    <button class="btn" type="submit" data-testid="contact-submit">Send enquiry</button>
  </form>
  <a class="call-cta" href="tel:+10000000000" data-testid="call-cta" data-cta>Call an advisor now</a>
</main>`,
  );
}

export function projectsPage(v: Variant): string {
  const cards = [
    ["Riverside Residences", "2 & 3 bedroom apartments by the river."],
    ["Oak Park Villas", "Family villas with private gardens."],
    ["Harbour View", "Waterfront homes with sea views."],
    ["Cedar Court", "Compact city homes near transit."],
    ["Hilltop Estate", "Detached homes with mountain views."],
    ["Maple Row", "Townhouses in a quiet neighbourhood."],
  ];
  const extra =
    v === "tall"
      ? `<section data-testid="extra-section"><h2 class="section-title">Upcoming launches</h2><div class="grid">${cards
          .slice(0, 3)
          .map(([t]) => `<div class="card"><h3>${t} Phase II</h3><p>Registrations open next quarter.</p></div>`)
          .join("")}</div></section>`
      : "";
  const cta = v === "broken" ? "" : `<p><a class="btn" href="/contact-us" data-testid="projects-cta" data-cta>Enquire about a project</a></p>`;
  return layout(
    v,
    "Projects",
    `<main class="wrap">
  <h1 class="section-title" id="about">Our projects</h1>
  <p>Six fictional developments used for visual testing.</p>
  <section class="grid" data-testid="project-grid">
    ${cards.map(([t, d]) => `<div class="card"><h3>${t}</h3><p>${d}</p></div>`).join("")}
  </section>
  ${cta}
  ${extra}
</main>`,
  );
}

export function probePage(): string {
  // Used only by SSRF tests: subresources pointing at disallowed/private targets.
  return `<!doctype html><html><head><meta charset="utf-8"><title>probe</title></head><body>
<h1 data-testid="probe">Probe</h1>
<img src="http://169.254.169.254/latest/meta-data/" alt="">
<img src="http://127.0.0.1:6379/" alt="">
<img src="https://evil.example/pixel.png" alt="">
<script>try{new WebSocket("ws://127.0.0.1:6379/")}catch(e){}</script>
</body></html>`;
}

export const HOUSE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="360" viewBox="0 0 560 360">
<rect width="560" height="360" fill="#dbe8e4"/>
<rect x="0" y="290" width="560" height="70" fill="#b9d3ca"/>
<polygon points="150,170 280,70 410,170" fill="#7a9e94"/>
<rect x="170" y="170" width="220" height="140" fill="#f4f7f6"/>
<rect x="255" y="230" width="50" height="80" fill="#12303a"/>
<rect x="190" y="195" width="45" height="40" fill="#9cc3d5"/>
<rect x="325" y="195" width="45" height="40" fill="#9cc3d5"/>
<circle cx="470" cy="80" r="34" fill="#f2d27a"/>
</svg>`;
