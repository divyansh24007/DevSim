// Project catalog matching the reference index table and ring showcase

const PROJECTS = [
  {
    no: 1,
    year: 2025,
    title: "Caslon Capita Visual System",
    client: "Caslon Capita",
    category: "Company",
    summary:
      "Modular typographic identity, systematic grid architecture, and multi-channel design tokens built for a modern venture partnership.",
    theme: "typographicGrid",
  },
  {
    no: 2,
    year: 2025,
    title: "Designed for Listening",
    client: "Museo Audio",
    category: "Company",
    summary:
      "Tactile acoustic product identity and spatial packaging direction inspired by classic industrial electronics.",
    theme: "audioOrange",
  },
  {
    no: 3,
    year: 2025,
    title: "Form Culture",
    client: "Form Systems",
    category: "Brand Strategy",
    summary:
      "Brand architecture and digital exhibition platform unifying hardware fabrication and editorial storytelling.",
    theme: "skyMinimal",
  },
  {
    no: 4,
    year: 2025,
    title: "The Language of Hair",
    client: "Forma Studio",
    category: "Brand Strategy",
    summary:
      "Editorial campaign, organic visual grammar, and studio monograph exploring texture, ritual, and sculptural silhouettes.",
    theme: "editorialCream",
  },
  {
    no: 5,
    year: 2024,
    title: "Property Listing App Interface",
    client: "Horizon Realty",
    category: "eCommerce",
    summary:
      "High-clarity architectural marketplace combining instant spatial filtering with calm editorial listing cards.",
    theme: "architectureSky",
  },
  {
    no: 6,
    year: 2024,
    title: "Sweet Morning with Cactus Walk",
    client: "Atelier Mier",
    category: "Brand Strategy",
    summary:
      "Botanical exhibition identity and printed monograph celebrating desert landscapes, warm mineral palettes, and slow craft.",
    theme: "botanicalCoral",
  },
  {
    no: 7,
    year: 2024,
    title: "Volume of Surface and Light",
    client: "Kunsthalle Nord",
    category: "Brand Strategy",
    summary:
      "Generative sculpture catalogue and spatial signage system mapping light diffraction across organic wireforms.",
    theme: "cactusDesert",
  },
  {
    no: 8,
    year: 2024,
    title: "Digital Drift",
    client: "Nordic Lab",
    category: "Research",
    summary:
      "Interactive motion research investigating procedural ring geometry, kinetic typography, and browser-native shaders.",
    theme: "kineticOrange",
  },
  {
    no: 9,
    year: 2024,
    title: "Fragments in Flux",
    client: "Archive 09",
    category: "Research",
    summary:
      "Experimental web archive organizing speculative computational studies into a continuous spatial index.",
    theme: "monolithDark",
  },
];

// Deterministic SVG artwork generator for both 3D ring cards and table hover previews
function makeArtworkDataUri(theme, seed = 0) {
  const svgs = {
    botanicalCoral: `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
        <rect width="320" height="240" fill="#e6e6e4"/>
        <g fill="none" stroke="#1b1b1b" stroke-width="0.9" opacity="0.88">
          ${Array.from({ length: 44 }, (_, i) => {
            const a = (i / 44) * Math.PI * 2;
            const r1 = 42 + ((i * 17 + seed) % 28);
            const cx = 160 + Math.cos(a) * 28;
            const cy = 96 + Math.sin(a) * 28;
            const d = `M ${cx.toFixed(1)} ${cy.toFixed(1)} Q ${(cx + Math.cos(a + 0.6) * r1).toFixed(1)} ${(cy + Math.sin(a + 0.6) * r1).toFixed(1)}, ${(cx + Math.cos(a) * r1).toFixed(1)} ${(cy + Math.sin(a) * r1).toFixed(1)}`;
            return `<path d="${d}"/><circle cx="${(cx + Math.cos(a) * r1).toFixed(1)}" cy="${(cy + Math.sin(a) * r1).toFixed(1)}" r="2.2"/>`;
          }).join("")}
          ${Array.from({ length: 34 }, (_, i) => {
            const a = (i / 34) * Math.PI * 2;
            const r2 = 28 + ((i * 13 + seed) % 22);
            const cx = 156 + Math.cos(a) * 18;
            const cy = 176 + Math.sin(a) * 18;
            return `<circle cx="${(cx + Math.cos(a) * r2).toFixed(1)}" cy="${(cy + Math.sin(a) * r2).toFixed(1)}" r="${(2 + (i % 4)).toFixed(1)}"/>`;
          }).join("")}
        </g>
      </svg>`,
    cactusDesert: `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
        <rect width="320" height="240" fill="#89bcc2"/>
        <path d="M90 240 Q158 100 225 240 Z" fill="#633e26"/>
        <circle cx="164" cy="94" r="36" fill="#d9a12b"/>
        <path d="M150 96 Q164 78 178 96 Q164 114 150 96Z" fill="#526a3b"/>
        <rect x="20" y="20" width="40" height="3" fill="#ffffff" opacity="0.6"/>
      </svg>`,
    audioOrange: `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
        <rect width="320" height="240" fill="#171717"/>
        <rect x="34" y="42" width="128" height="156" rx="12" fill="#e65319"/>
        <circle cx="98" cy="100" r="32" fill="#171717"/>
        <circle cx="98" cy="100" r="12" fill="#f3f3f1"/>
        <rect x="190" y="54" width="96" height="132" rx="6" fill="#2c2c2c"/>
        <circle cx="238" cy="144" r="18" fill="#e65319"/>
      </svg>`,
    typographicGrid: `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
        <rect width="320" height="240" fill="#f6f6f4"/>
        <g stroke="#222" stroke-width="1" fill="none" opacity="0.7">
          <line x1="70" y1="60" x2="160" y2="120"/><line x1="250" y1="60" x2="160" y2="120"/>
          <line x1="70" y1="180" x2="160" y2="120"/><line x1="250" y1="180" x2="160" y2="120"/>
        </g>
        <circle cx="70" cy="60" r="16" fill="#505050"/><circle cx="250" cy="60" r="16" fill="#505050"/>
        <circle cx="160" cy="120" r="20" fill="#181818"/>
        <circle cx="70" cy="180" r="16" fill="#505050"/><circle cx="250" cy="180" r="16" fill="#505050"/>
      </svg>`,
    architectureSky: `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
        <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#8ebde6"/><stop offset="100%" stop-color="#e9f2f9"/></linearGradient></defs>
        <rect width="320" height="240" fill="url(#sky)"/>
        <rect x="44" y="88" width="232" height="152" fill="#f7f7f5"/>
        <rect x="64" y="114" width="84" height="126" fill="#c7d4df"/>
        <rect x="168" y="114" width="88" height="86" fill="#1f2933"/>
      </svg>`,
    editorialCream: `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
        <rect width="320" height="240" fill="#efe9df"/>
        <circle cx="160" cy="116" r="56" fill="#d9cfc0"/>
        <path d="M122 140 Q160 66 198 140 Z" fill="#2c241d"/>
        <rect x="52" y="196" width="216" height="6" fill="#2c241d" opacity="0.25"/>
      </svg>`,
    kineticOrange: `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
        <rect width="320" height="240" fill="#0d0d0d"/>
        <rect x="28" y="28" width="264" height="184" fill="#d94e14"/>
        <path d="M28 175 L292 48 L292 212 L28 212 Z" fill="#141414"/>
        <circle cx="96" cy="96" r="26" fill="#f5f5f3"/>
      </svg>`,
    skyMinimal: `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
        <rect width="320" height="240" fill="#f5f5f3"/>
        <rect x="24" y="24" width="272" height="192" fill="#ffffff" stroke="#111" stroke-width="8"/>
        <rect x="48" y="48" width="90" height="144" fill="#e2e2df"/>
        <rect x="156" y="48" width="116" height="68" fill="#d65a28"/>
      </svg>`,
    monolithDark: `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">
        <rect width="320" height="240" fill="#1e1e1e"/>
        <rect x="78" y="34" width="164" height="172" fill="#f3f3f1"/>
        <rect x="128" y="96" width="64" height="96" fill="#d9922b"/>
        <circle cx="160" cy="70" r="14" fill="#1e1e1e"/>
      </svg>`,
  };
  const svg = (svgs[theme] || svgs.botanicalCoral).replace(/\s+/g, " ").trim();
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
