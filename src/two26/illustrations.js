// Bespoke Two26-style vector illustrations adapted for DevSim engineering motifs

function getHeroEdgeLoopsSvg() {
  return `
    <svg viewBox="0 0 1440 680" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
      <path d="M -80 180 C 90 310, 120 490, -70 570 C 120 460, 70 300, -80 280" stroke="#2E5E55" stroke-width="24" stroke-linecap="round"/>
      <path d="M 1520 110 C 1270 150, 1210 350, 1490 420 C 1320 330, 1340 160, 1520 210" stroke="#2E5E55" stroke-width="24" stroke-linecap="round"/>
    </svg>
  `;
}

function getHeroIllustrationSvg() {
  return `
    <svg viewBox="0 0 980 310" fill="none" xmlns="http://www.w3.org/2000/svg" style="overflow:visible">
      <!-- Left Desk Motif: Brownfield Bug Terminal (#101 BUG) -->
      <g class="hero-desk-badge hero-desk-left" transform="translate(34, 198)" stroke="#111" stroke-width="3" stroke-linejoin="round">
        <rect x="6" y="14" width="118" height="76" rx="14" fill="#111"/>
        <rect x="16" y="24" width="98" height="46" rx="8" fill="#F3E7D3"/>
        <text x="65" y="54" text-anchor="middle" fill="#2E5E55" stroke="none" font-family="Antonio, sans-serif" font-weight="700" font-size="24">#101 BUG</text>
        <path d="M40 90 L30 104 M90 90 L100 104" stroke="#111" stroke-width="4" stroke-linecap="round"/>
        <circle cx="116" cy="14" r="12" fill="#2E5E55"/>
      </g>

      <!-- Engineer 1 carrying DEV placard (strides in from left end) -->
      <g class="hero-walker hero-walker-left">
      <g transform="translate(268, 20)" stroke="#111" stroke-width="3" stroke-linejoin="round">
        <path d="M104 176 L88 248 L112 248 L128 190" fill="#F3E7D3"/>
        <path d="M126 184 L158 256 L180 250 L146 174" fill="#F3E7D3"/>
        <path d="M84 248 L116 248 L120 270 L66 270 Z" fill="#111"/>
        <path d="M156 254 L184 248 L192 268 L148 272 Z" fill="#111"/>
        <path d="M96 86 C114 78, 148 82, 152 104 L156 184 L96 184 Z" fill="#2E5E55"/>
        <circle cx="128" cy="54" r="22" fill="#F3E7D3"/>
        <path d="M104 48 C102 26, 144 22, 148 38 C134 38, 118 42, 104 48 Z" fill="#111"/>
        <rect x="130" y="45" width="18" height="10" rx="2" fill="#111"/>
        <g transform="translate(8, 100) rotate(-6)">
          <rect x="0" y="0" width="164" height="92" fill="#F3E7D3"/>
          <text x="68" y="64" text-anchor="middle" fill="#2E5E55" stroke="none" font-family="Antonio, sans-serif" font-weight="700" font-size="56">DEV</text>
        </g>
        <path d="M122 98 L120 164 L134 164 L136 98" fill="#2E5E55"/>
      </g>
      </g>

      <!-- Engineer 2 carrying SIM placard (strides in from right end) -->
      <g class="hero-walker hero-walker-right">
      <g transform="translate(494, 16)" stroke="#111" stroke-width="3" stroke-linejoin="round">
        <path d="M92 174 L48 268 L84 268 L116 196 L152 268 L188 262 L134 168 Z" fill="#2E5E55"/>
        <path d="M44 268 L88 268 L90 282 L38 282 Z" fill="#F3E7D3"/>
        <path d="M150 264 L190 256 L198 270 L146 278 Z" fill="#F3E7D3"/>
        <path d="M90 88 C94 74, 134 74, 138 92 L138 172 L92 172 Z" fill="#F3E7D3"/>
        <path d="M90 36 C70 46, 68 82, 86 92 C98 80, 126 74, 134 56 C134 36, 112 24, 90 36 Z" fill="#D6C3A3"/>
        <circle cx="116" cy="54" r="20" fill="#F3E7D3"/>
        <circle cx="126" cy="52" r="2.2" fill="#111"/>
        <g transform="translate(28, 92) rotate(5)">
          <rect x="0" y="0" width="168" height="92" fill="#F3E7D3"/>
          <text x="84" y="64" text-anchor="middle" fill="#2E5E55" stroke="none" font-family="Antonio, sans-serif" font-weight="700" font-size="56">SIM</text>
        </g>
        <path d="M108 102 C82 118, 86 154, 128 154" fill="none"/>
      </g>
      </g>

      <!-- Unite Spark when DEV & SIM come together -->
      <g class="hero-unite-spark" transform="translate(490, 146)">
        <circle cx="0" cy="0" r="14" fill="#2E5E55" stroke="#F3E7D3" stroke-width="3"/>
        <path d="M-5 0 H5 M0 -5 V5" stroke="#F3E7D3" stroke-width="2.5" stroke-linecap="round"/>
      </g>

      <!-- Right Desk Motif: Pull Request Card (PR-101) -->
      <g class="hero-desk-badge hero-desk-right" transform="translate(804, 194)" stroke="#111" stroke-width="3" stroke-linejoin="round">
        <rect x="0" y="18" width="132" height="80" rx="14" fill="#F3E7D3"/>
        <rect x="14" y="34" width="66" height="10" rx="5" fill="#5A8A7A" stroke="none"/>
        <rect x="14" y="54" width="102" height="8" rx="4" fill="#111" stroke="none"/>
        <rect x="14" y="70" width="76" height="8" rx="4" fill="#111" opacity="0.35" stroke="none"/>
        <circle cx="114" cy="20" r="14" fill="#2E5E55"/>
        <text x="114" y="25" text-anchor="middle" fill="#F3E7D3" stroke="none" font-family="Antonio, sans-serif" font-weight="700" font-size="14">PR</text>
      </g>
    </svg>
  `;
}

function getSleepingCatSvg() {
  return `
    <svg viewBox="0 0 360 250" fill="none" xmlns="http://www.w3.org/2000/svg">
      <!-- Engineering Terminal & Coffee Bug-Hunter Motif -->
      <g fill="#111" font-family="Antonio, sans-serif" font-weight="700" font-size="24">
        <text x="58" y="52" transform="rotate(-10 58 52)">BROWNFIELD</text>
        <text x="74" y="78" transform="rotate(-6 74 78)" fill="#2E5E55">TESTS &amp; AST</text>
      </g>
      <g stroke="#111" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
        <!-- Terminal Desk Base -->
        <rect x="30" y="132" width="224" height="92" rx="20" fill="#FFFFFF"/>
        <rect x="46" y="148" width="192" height="60" rx="10" fill="#F3E7D3"/>
        <text x="136" y="186" text-anchor="middle" fill="#111" stroke="none" font-family="Antonio, sans-serif" font-weight="700" font-size="28">BUG-101 LAB</text>
        <rect class="term-cursor" x="206" y="164" width="9" height="22" rx="2" fill="#2E5E55" stroke="none"/>
        <!-- Coffee Mug -->
        <rect x="268" y="160" width="52" height="62" rx="10" fill="#2E5E55"/>
        <path d="M320 174 C340 174, 340 206, 320 206" fill="none"/>
        <path class="cat-steam" d="M284 146 Q290 134 284 122 M302 146 Q308 134 302 122" />
      </g>
      <!-- Chunky Arrow pointing at Bug Terminal -->
      <g transform="translate(168, 52) rotate(12)">
        <polygon points="18,0 44,4 38,54 58,56 26,104 -2,52 14,52" fill="#111"/>
        <polygon points="14,-4 40,0 34,50 54,52 22,100 -6,48 10,48" fill="#5A8A7A" stroke="#111" stroke-width="3.5" stroke-linejoin="round"/>
      </g>
    </svg>
  `;
}

function getProjectArtworkDataUri(project, isAlt = false) {
  const bg = isAlt ? project.altBg : project.bg;
  const fg = isAlt ? project.bg : project.accent;
  const label = project.title.replace(/&/g, "&amp;");
  const fontSize = label.length > 14 ? 28 : label.length > 10 ? 34 : 42;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 640">
      <rect width="480" height="640" fill="${bg}"/>
      <circle cx="240" cy="250" r="142" fill="${fg}" opacity="0.16"/>
      <rect x="82" y="130" width="316" height="330" rx="34" fill="${fg}"/>
      <circle cx="240" cy="245" r="54" fill="${bg}"/>
      <rect x="148" y="330" width="184" height="22" rx="11" fill="${bg}"/>
      <rect x="180" y="366" width="120" height="16" rx="8" fill="${bg}" opacity="0.7"/>
      <text x="240" y="546" text-anchor="middle" fill="${fg}" font-family="Antonio, sans-serif" font-weight="700" font-size="${fontSize}" letter-spacing="1">${label}</text>
    </svg>
  `.replace(/\s+/g, " ").trim();
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function getContactIllustrationSvg() {
  return `
    <svg viewBox="0 0 640 150" fill="none" xmlns="http://www.w3.org/2000/svg">
      <g transform="translate(80, 26)" stroke="#111" stroke-width="4" stroke-linejoin="round">
        <rect x="0" y="20" width="136" height="84" rx="16" fill="#F3E7D3"/>
        <text x="68" y="70" text-anchor="middle" fill="#2E5E55" stroke="none" font-family="Antonio, sans-serif" font-weight="700" font-size="24">SANDBOX AST</text>
      </g>
      <g transform="translate(262, 16)" stroke="#111" stroke-width="4" stroke-linejoin="round">
        <circle cx="58" cy="48" r="30" fill="#F3E7D3"/>
        <path d="M30 42 C32 16, 84 16, 86 42 C74 32, 42 32, 30 42 Z" fill="#111"/>
        <path d="M22 132 C22 96, 94 96, 94 132 Z" fill="#111"/>
      </g>
      <g transform="translate(426, 26)" stroke="#111" stroke-width="4" stroke-linejoin="round">
        <rect x="0" y="20" width="144" height="84" rx="16" fill="#111"/>
        <text x="72" y="70" text-anchor="middle" fill="#F3E7D3" stroke="none" font-family="Antonio, sans-serif" font-weight="700" font-size="24">PR-101 VERIFIED</text>
      </g>
    </svg>
  `;
}

function getFooterSwirlsSvg() {
  return `
    <svg viewBox="0 0 1440 520" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
      <g stroke="#5A8A7A" stroke-width="2.5" opacity="0.65">
        <path d="M -80 110 C 260 20, 480 280, 860 160 C 1180 60, 1340 240, 1540 140"/>
        <path d="M -80 320 C 240 440, 620 210, 960 360 C 1220 470, 1380 310, 1540 380"/>
        <circle cx="1180" cy="140" r="190"/>
      </g>
    </svg>
  `;
}

function getModuleAvatarSvg(id) {
  const faces = {
    lab: `<circle cx="22" cy="22" r="22" fill="#8FB7A9"/><path d="M8 44c2-10 26-10 28 0Z" fill="#152522"/><circle cx="22" cy="20" r="9.5" fill="#F3E7D3" stroke="#111" stroke-width="1.8"/><path d="M12.5 18c1-7 18-8 19-1-5-2-13-2-19 1Z" fill="#111"/><rect x="14.5" y="18" width="6.5" height="4.5" rx="1.2" fill="#2E5E55" stroke="#111" stroke-width="1.2"/><rect x="23" y="18" width="6.5" height="4.5" rx="1.2" fill="#2E5E55" stroke="#111" stroke-width="1.2"/><line x1="21" y1="20" x2="23" y2="20" stroke="#111" stroke-width="1.4"/>`,
    sprint: `<circle cx="22" cy="22" r="22" fill="#2E5E55"/><path d="M7 44c3-11 27-11 30 0Z" fill="#D6C3A3"/><circle cx="22" cy="20" r="9.5" fill="#F3E7D3" stroke="#111" stroke-width="1.8"/><path d="M11 20a11 11 0 0 1 22 0" fill="none" stroke="#8FB7A9" stroke-width="3" stroke-linecap="round"/><rect x="9" y="17" width="4" height="7" rx="2" fill="#111"/><rect x="31" y="17" width="4" height="7" rx="2" fill="#111"/><circle cx="19" cy="20" r="1.2" fill="#111"/><circle cx="25" cy="20" r="1.2" fill="#111"/>`,
    portfolio: `<circle cx="22" cy="22" r="22" fill="#D6C3A3"/><path d="M7 44c3-11 27-11 30 0Z" fill="#2E5E55"/><path d="M11 19c0-9 22-9 22 0 0 4-2 8-4 9H15c-2-1-4-5-4-9Z" fill="#152522"/><circle cx="22" cy="20" r="8.5" fill="#F3E7D3" stroke="#111" stroke-width="1.6"/><circle cx="19.5" cy="20" r="1.2" fill="#111"/><circle cx="24.5" cy="20" r="1.2" fill="#111"/><path d="M19.5 23.5c1.5 1.5 3.5 1.5 5 0" stroke="#111" stroke-width="1.3" stroke-linecap="round"/><circle cx="34" cy="11" r="4.5" fill="#0F6239" stroke="#fff" stroke-width="1.2"/>`,
    mentors: `<circle cx="22" cy="22" r="22" fill="#5A8A7A"/><path d="M8 44c3-10 25-10 28 0Z" fill="#152522"/><line x1="22" y1="6" x2="22" y2="11" stroke="#F3E7D3" stroke-width="2" stroke-linecap="round"/><circle cx="22" cy="6" r="2.2" fill="#F3E7D3"/><rect x="12" y="11" width="20" height="17" rx="7" fill="#F3E7D3" stroke="#111" stroke-width="1.8"/><rect x="15" y="16" width="14" height="6" rx="3" fill="#152522"/><circle cx="19" cy="19" r="1.4" fill="#6BE5A4"/><circle cx="25" cy="19" r="1.4" fill="#6BE5A4"/>`,
    community: `<circle cx="22" cy="22" r="22" fill="#152522"/><path d="M8 44c2-10 26-10 28 0Z" fill="#8FB7A9"/><circle cx="22" cy="20" r="9.5" fill="#F3E7D3" stroke="#111" stroke-width="1.6"/><path d="M13 16c2-6 16-6 18 0-6-2-12-2-18 0Z" fill="#B85D3B"/><circle cx="18.5" cy="20" r="3" fill="none" stroke="#111" stroke-width="1.3"/><circle cx="25.5" cy="20" r="3" fill="none" stroke="#111" stroke-width="1.3"/><path d="M19.5 25c1.8 1 3.2 1 5 0" stroke="#111" stroke-width="1.3" stroke-linecap="round"/>`,
    faculty: `<circle cx="22" cy="22" r="22" fill="#F3E7D3"/><path d="M7 44c3-11 27-11 30 0Z" fill="#B85D3B"/><circle cx="22" cy="21" r="9" fill="#D6C3A3" stroke="#111" stroke-width="1.7"/><polygon points="22,6 34,11 22,15 10,11" fill="#152522" stroke="#111" stroke-width="1.2"/><circle cx="19" cy="21" r="1.2" fill="#111"/><circle cx="25" cy="21" r="1.2" fill="#111"/><path d="M19.5 24.5h5" stroke="#111" stroke-width="1.4" stroke-linecap="round"/>`,
  };
  return `<svg viewBox="0 0 44 44" width="44" height="44" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${faces[id] || faces.lab}</svg>`;
}
