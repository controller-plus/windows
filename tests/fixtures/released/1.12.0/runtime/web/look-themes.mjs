// Native app finish palettes, expressed in the shared canvas painter's fields.
import { padTheme, shade } from "../sdk/web/gamepad-paint.mjs";
const finishes = {
  "graphite": {
    "fx": "none",
    "pro": false,
    "body": [
      "#4b4c55",
      "#2a2b31"
    ],
    "buttons": [
      "#f2c12e",
      "#e0473f",
      "#3fb35f",
      "#3a78d8"
    ],
    "dpad": "#18181c",
    "print": "#a9a9b6",
    "bezel": "#202026"
  },
  "snow": {
    "fx": "none",
    "pro": false,
    "body": [
      "#f7f7f5",
      "#dadad6"
    ],
    "buttons": [
      "#2d2d33",
      "#2d2d33",
      "#2d2d33",
      "#2d2d33"
    ],
    "labels": [
      "#f2c12e",
      "#ff5a52",
      "#4cd47a",
      "#58a6ff"
    ],
    "dpad": "#2d2d33",
    "print": "#8b8b96"
  },
  "brick": {
    "fx": "none",
    "pro": false,
    "body": [
      "#cbc7c1",
      "#aaa6a0"
    ],
    "buttons": [
      "#9e2a5e",
      "#9e2a5e",
      "#9e2a5e",
      "#9e2a5e"
    ],
    "dpad": "#2b2b2e",
    "print": "#2f2c6e",
    "bezel": "#5c5a66",
    "lcd": [
      "#8bac0f",
      "#0f380f"
    ]
  },
  "super-purple": {
    "fx": "sheen",
    "body": [
      "#d6d3cd",
      "#b5b1ab"
    ],
    "buttons": [
      "#c4bdea",
      "#5b4fa6",
      "#5b4fa6",
      "#c4bdea"
    ],
    "labels": [
      "#3c3375",
      "#ffffff",
      "#ffffff",
      "#3c3375"
    ],
    "dpad": "#2b2a30",
    "dish": "#a9a3c8",
    "print": "#5b4fa6"
  },
  "eight-bit": {
    "fx": "sheen",
    "body": [
      "#dcd9d3",
      "#bdb9b3"
    ],
    "buttons": [
      "#c8202f",
      "#c8202f",
      "#c8202f",
      "#c8202f"
    ],
    "dpad": "#151517",
    "dish": "#1f1f22",
    "recess": "#2a2a2e",
    "print": "#c8202f"
  },
  "cube": {
    "fx": "sheen",
    "body": [
      "#5c50bb",
      "#372d84"
    ],
    "buttons": [
      "#cbc8dc",
      "#e5393b",
      "#2fbf5b",
      "#cbc8dc"
    ],
    "labels": [
      "#372d84",
      "#ffffff",
      "#ffffff",
      "#372d84"
    ],
    "dpad": "#241f5c",
    "print": "#d9d5ff",
    "bezel": "#1f1a4f",
    "rim": "#d9d5ff"
  },
  "spice": {
    "fx": "sheen",
    "body": [
      "#f6932d",
      "#c85e0e"
    ],
    "buttons": [
      "#f3dcc2",
      "#e5393b",
      "#2fbf5b",
      "#f3dcc2"
    ],
    "labels": [
      "#8a3f05",
      "#ffffff",
      "#ffffff",
      "#8a3f05"
    ],
    "dpad": "#5a2c05",
    "print": "#fff1df",
    "bezel": "#4a2405",
    "rim": "#ffe2c2"
  },
  "robot-white": {
    "fx": "sheen",
    "body": [
      "#f3f4f6",
      "#d2d5db"
    ],
    "buttons": [
      "#1b1c20",
      "#1b1c20",
      "#1b1c20",
      "#1b1c20"
    ],
    "labels": [
      "#f2c12e",
      "#ff5a52",
      "#4cd47a",
      "#58a6ff"
    ],
    "dpad": "#1b1c20",
    "dish": "#c9ccd3",
    "print": "#7c808b",
    "accent": [
      "#4fc3f7"
    ]
  },
  "midnight-six": {
    "fx": "sheen",
    "body": [
      "#2c2c31",
      "#121214"
    ],
    "buttons": [
      "#3b3b42",
      "#3b3b42",
      "#3b3b42",
      "#3b3b42"
    ],
    "labels": [
      "#ff5252",
      "#ff5252",
      "#ff5252",
      "#ff5252"
    ],
    "dpad": "#0e0e10",
    "print": "#d8d8de",
    "bezel": "#0b0b0d",
    "rim": "#9a9aa6",
    "rimAlpha": 0.35,
    "accent": [
      "#ff5252"
    ]
  },
  "swirl": {
    "fx": "sheen",
    "body": [
      "#f3f1ec",
      "#d4d1c9"
    ],
    "buttons": [
      "#f2c12e",
      "#e0473f",
      "#3a78d8",
      "#3fb35f"
    ],
    "dpad": "#3a3a40",
    "print": "#e8721c",
    "lcd": [
      "#16161b",
      "#ff8a2a"
    ],
    "lcdGlow": true,
    "accent": [
      "#ff8a2a"
    ]
  },
  "red-visor": {
    "fx": "neon",
    "body": [
      "#1c0a0d",
      "#0a0304"
    ],
    "buttons": [
      "#c1121f",
      "#c1121f",
      "#c1121f",
      "#c1121f"
    ],
    "labels": [
      "#ffd6d9",
      "#ffd6d9",
      "#ffd6d9",
      "#ffd6d9"
    ],
    "dpad": "#2a0b0e",
    "print": "#ff6b6b",
    "bumper": "#2a0e12",
    "bezel": "#120304",
    "lcd": [
      "#120000",
      "#ff2b2b"
    ],
    "lcdGlow": true,
    "rim": "#ff2b2b",
    "rimAlpha": 0.35,
    "accent": [
      "#ff2b2b",
      "#ff6a6a",
      "#b3001b",
      "#ff2b2b"
    ]
  },
  "arcade": {
    "fx": "sheen",
    "body": [
      "#1e1e25",
      "#0d0d11"
    ],
    "buttons": [
      "#ffd400",
      "#ff2e3d",
      "#00c853",
      "#1e88e5"
    ],
    "dpad": "#e8e8ec",
    "print": "#ffffff",
    "bezel": "#0a0a0d",
    "lcd": [
      "#050508",
      "#39ff8e"
    ],
    "lcdGlow": true,
    "rim": "#ff2e3d",
    "rimAlpha": 0.3,
    "accent": [
      "#ff2e3d",
      "#ffd400"
    ]
  },
  "mint": {
    "fx": "sheen",
    "body": [
      "#c4f2de",
      "#94d8bc"
    ],
    "buttons": [
      "#ff9ec7",
      "#ffd6a5",
      "#a0c4ff",
      "#cdb4db"
    ],
    "labels": [
      "#5a2b45",
      "#5a3a12",
      "#1f3b6b",
      "#3e2a4f"
    ],
    "dpad": "#4f6b62",
    "print": "#3f6b5c"
  },
  "bubblegum": {
    "fx": "sheen",
    "body": [
      "#ffc6df",
      "#f59ac2"
    ],
    "buttons": [
      "#ffffff",
      "#7ee0e0",
      "#ffffff",
      "#7ee0e0"
    ],
    "labels": [
      "#c2457e",
      "#1e6b6b",
      "#c2457e",
      "#1e6b6b"
    ],
    "dpad": "#b8417a",
    "print": "#a8346a"
  },
  "lavender": {
    "fx": "sheen",
    "body": [
      "#dccbf7",
      "#b9a1e8"
    ],
    "buttons": [
      "#fff3b0",
      "#ffb3c6",
      "#bde0fe",
      "#caffbf"
    ],
    "labels": [
      "#5b4b8a",
      "#5b4b8a",
      "#5b4b8a",
      "#5b4b8a"
    ],
    "dpad": "#5b4b8a",
    "print": "#5b4b8a"
  },
  "peach": {
    "fx": "sheen",
    "body": [
      "#ffdcbd",
      "#f4b087"
    ],
    "buttons": [
      "#118ab2",
      "#ff8fab",
      "#ffd166",
      "#06d6a0"
    ],
    "dpad": "#8a4b3a",
    "print": "#8a4b3a"
  },
  "gold": {
    "fx": "sheen",
    "body": [
      "#f7da7d",
      "#b5832a"
    ],
    "buttons": [
      "#1c1c1f",
      "#1c1c1f",
      "#1c1c1f",
      "#1c1c1f"
    ],
    "labels": [
      "#f7da7d",
      "#f7da7d",
      "#f7da7d",
      "#f7da7d"
    ],
    "dpad": "#1c1c1f",
    "dish": "#9a6e1f",
    "print": "#5a3d08",
    "bumper": "#ecca66",
    "rim": "#fff6d0",
    "rimAlpha": 0.9,
    "accent": [
      "#fff1b8"
    ]
  },
  "chrome": {
    "fx": "sheen",
    "body": [
      "#eef0f3",
      "#959ca7"
    ],
    "buttons": [
      "#2b2f36",
      "#2b2f36",
      "#2b2f36",
      "#2b2f36"
    ],
    "labels": [
      "#f2c12e",
      "#ff5a52",
      "#4cd47a",
      "#58a6ff"
    ],
    "dpad": "#2b2f36",
    "dish": "#7b828d",
    "print": "#3b4049",
    "rim": "#ffffff",
    "rimAlpha": 0.95,
    "accent": [
      "#ffffff"
    ]
  },
  "split-neon": {
    "fx": "sheen",
    "body": [
      "#22c6f0",
      "#0a96bd"
    ],
    "buttons": [
      "#2b2b30",
      "#2b2b30",
      "#2b2b30",
      "#2b2b30"
    ],
    "labels": [
      "#ffffff",
      "#ffffff",
      "#ffffff",
      "#ffffff"
    ],
    "dpad": "#2b2b30",
    "print": "#ffffff",
    "bezel": "#18181c",
    "split": [
      "#0ab9e6",
      "#ff3c28"
    ]
  },
  "woodgrain": {
    "fx": "sheen",
    "body": [
      "#28252a",
      "#121013"
    ],
    "buttons": [
      "#3a3539",
      "#f08a24",
      "#f08a24",
      "#3a3539"
    ],
    "dpad": "#151314",
    "dish": "#1d1a1c",
    "print": "#e9d8b8",
    "bezel": "#0c0b0c",
    "texture": "wood"
  },
  "carbon": {
    "fx": "sheen",
    "body": [
      "#2d2f34",
      "#16171a"
    ],
    "buttons": [
      "#e6e6ea",
      "#ff4d4d",
      "#4dd0ff",
      "#ffd24d"
    ],
    "dpad": "#0f1012",
    "print": "#c8cad2",
    "bezel": "#0a0a0c",
    "rim": "#c8cad2",
    "rimAlpha": 0.4,
    "accent": [
      "#ff4d4d"
    ],
    "texture": "carbon"
  },
  "camo": {
    "fx": "sheen",
    "body": [
      "#6c7b50",
      "#4a5536"
    ],
    "buttons": [
      "#c2b280",
      "#8b5a2b",
      "#c2b280",
      "#8b5a2b"
    ],
    "dpad": "#2e3324",
    "print": "#e6dcc0",
    "bezel": "#262a1e",
    "texture": "camo"
  },
  "galaxy": {
    "fx": "galaxy",
    "body": [
      "#1c1344",
      "#070513"
    ],
    "buttons": [
      "#b388ff",
      "#ff80ab",
      "#80d8ff",
      "#ccff90"
    ],
    "dpad": "#0d0a24",
    "print": "#c9bfff",
    "bezel": "#05030e",
    "lcd": [
      "#05030f",
      "#d1c4ff"
    ],
    "lcdGlow": true,
    "rim": "#b388ff",
    "rimAlpha": 0.4,
    "accent": [
      "#b388ff",
      "#80d8ff",
      "#ff80ab"
    ]
  },
  "lava": {
    "fx": "lava",
    "body": [
      "#3c0e0c",
      "#170403"
    ],
    "buttons": [
      "#ffb300",
      "#ff3d00",
      "#ffd180",
      "#ff6e40"
    ],
    "dpad": "#200605",
    "print": "#ffb08a",
    "bezel": "#120302",
    "lcd": [
      "#1a0500",
      "#ff9e40"
    ],
    "lcdGlow": true,
    "rim": "#ff6e40",
    "rimAlpha": 0.45,
    "accent": [
      "#ff6e40",
      "#ffb300",
      "#ff3d00"
    ]
  },
  "synthwave": {
    "fx": "synthwave",
    "body": [
      "#2d0b45",
      "#6b0f5a"
    ],
    "buttons": [
      "#00e5ff",
      "#ff2e88",
      "#ffe259",
      "#7c4dff"
    ],
    "dpad": "#180626",
    "print": "#ff9be6",
    "bezel": "#0f0318",
    "lcd": [
      "#12001f",
      "#ff8ae2"
    ],
    "lcdGlow": true,
    "rim": "#ff2e88",
    "rimAlpha": 0.5,
    "accent": [
      "#ff2e88",
      "#00e5ff",
      "#ffe259"
    ]
  },
  "aurora": {
    "fx": "aurora",
    "body": [
      "#0d2d3c",
      "#05111a"
    ],
    "buttons": [
      "#69f0ae",
      "#40c4ff",
      "#b388ff",
      "#ffff8d"
    ],
    "dpad": "#06161f",
    "print": "#a7ffeb",
    "bezel": "#03090d",
    "lcd": [
      "#021018",
      "#9fffe0"
    ],
    "lcdGlow": true,
    "rim": "#69f0ae",
    "rimAlpha": 0.4,
    "accent": [
      "#69f0ae",
      "#40c4ff",
      "#b388ff"
    ]
  },
  "rainbow": {
    "fx": "rainbow",
    "body": [
      "#1d1d25",
      "#0c0c11"
    ],
    "buttons": [
      "#ff5252",
      "#ffd740",
      "#69f0ae",
      "#40c4ff"
    ],
    "dpad": "#101015",
    "print": "#e0e0ea",
    "bezel": "#08080b",
    "lcd": [
      "#07070a",
      "#ffffff"
    ],
    "lcdGlow": true,
    "accent": [
      "#ff5252",
      "#ffd740",
      "#69f0ae",
      "#40c4ff",
      "#b388ff",
      "#ff5252"
    ]
  },
  "atomic": {
    "fx": "crystal",
    "body": [
      "#7d4bb3",
      "#3e2066"
    ],
    "alpha": [
      0.55,
      0.72
    ],
    "buttons": [
      "#f2c12e",
      "#e5393b",
      "#3a78d8",
      "#2fbf5b"
    ],
    "dpad": "#1d2530",
    "print": "#eadcff",
    "stick": "#1d2530",
    "bezel": "#14141a",
    "lcd": [
      "#0d0d14",
      "#e0c8ff"
    ],
    "lcdGlow": true,
    "rimAlpha": 0.85,
    "accent": [
      "#ffffff",
      "#e0c8ff"
    ]
  },
  "jungle": {
    "fx": "crystal",
    "body": [
      "#43a851",
      "#1d5a26"
    ],
    "alpha": [
      0.55,
      0.72
    ],
    "buttons": [
      "#f2c12e",
      "#e5393b",
      "#3a78d8",
      "#2fbf5b"
    ],
    "dpad": "#1d2530",
    "print": "#e2ffe6",
    "stick": "#1d2530",
    "bezel": "#14141a",
    "lcd": [
      "#0d0d14",
      "#c8ffcf"
    ],
    "lcdGlow": true,
    "rimAlpha": 0.85,
    "accent": [
      "#ffffff",
      "#c8ffcf"
    ]
  },
  "ice": {
    "fx": "crystal",
    "body": [
      "#8fd3ff",
      "#2c6c9c"
    ],
    "alpha": [
      0.55,
      0.72
    ],
    "buttons": [
      "#f2c12e",
      "#e5393b",
      "#3a78d8",
      "#2fbf5b"
    ],
    "dpad": "#1d2530",
    "print": "#eaf8ff",
    "stick": "#1d2530",
    "bezel": "#14141a",
    "lcd": [
      "#0d0d14",
      "#d6f1ff"
    ],
    "lcdGlow": true,
    "rimAlpha": 0.85,
    "accent": [
      "#ffffff",
      "#d6f1ff"
    ]
  },
  "fire": {
    "fx": "crystal",
    "body": [
      "#ff6d3f",
      "#a3201b"
    ],
    "alpha": [
      0.55,
      0.72
    ],
    "buttons": [
      "#f2c12e",
      "#e5393b",
      "#3a78d8",
      "#2fbf5b"
    ],
    "dpad": "#1d2530",
    "print": "#fff0e8",
    "stick": "#1d2530",
    "bezel": "#14141a",
    "lcd": [
      "#0d0d14",
      "#ffd2bf"
    ],
    "lcdGlow": true,
    "rimAlpha": 0.85,
    "accent": [
      "#ffffff",
      "#ffd2bf"
    ]
  },
  "smoke": {
    "fx": "crystal",
    "body": [
      "#6d6d78",
      "#1d1d23"
    ],
    "alpha": [
      0.55,
      0.72
    ],
    "buttons": [
      "#f2c12e",
      "#e5393b",
      "#3a78d8",
      "#2fbf5b"
    ],
    "dpad": "#1d2530",
    "print": "#f2f2f7",
    "stick": "#1d2530",
    "bezel": "#14141a",
    "lcd": [
      "#0d0d14",
      "#e6e6f0"
    ],
    "lcdGlow": true,
    "rimAlpha": 0.85,
    "accent": [
      "#ffffff",
      "#e6e6f0"
    ]
  }
};
const rgb = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
const hex = values => "#" + values.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => hex(rgb(a).map((v, i) => v * (1 - t) + rgb(b)[i] * t));
const alpha = (color, a = 1) => a === 1 ? color : color.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0");
const ink = (color, dark = "#26222e") => rgb(color).reduce((n, v, i) => n + v * [.299, .587, .114][i], 0) / 255 > .62 ? dark : "#ffffff";
export function previewTheme(skin, colour = null, lcdColour = null) {
  const f = finishes[skin];
  let theme = { ...padTheme(skin), fx: { classic: "none", neon: "neon", crystal: "crystal", afterglow: "afterglow", indigo: "indigo" }[skin] || "sheen" };
  if (f) {
    const [top, bottom] = f.body, [a, b] = f.alpha || [1, 1], mid = mix(top, bottom, .5);
    theme = { top: alpha(top, a), bottom: alpha(bottom, b), rim: alpha(f.rim || "#ffffff", f.rimAlpha ?? .6),
      dish: f.dish || alpha(shade(mid, -.16), b), recess: f.recess || alpha(shade(top, -.07), a),
      dpad: f.dpad || "#26262b", buttons: f.buttons, labels: f.labels || f.buttons.map(c => ink(c)),
      rubber: mix(bottom, "#000000", .45), print: f.print || ink(mid, shade(mid, -.55)),
      bumper: f.bumper || alpha(shade(top, .05), a), stick: f.stick || "#25252b", bezel: f.bezel || "#3f3d49",
      lcd: (f.lcd || ["#a9b88d"])[0], ink: (f.lcd || [null, "#1f3020"])[1], accent: f.accent?.[0] || "#c8323a",
      accents: f.accent || [], split: f.split, texture: f.texture, fx: f.fx };
  }
  if (colour) Object.assign(theme, { top: colour, bottom: shade(colour, -.25), bumper: colour });
  if (lcdColour) Object.assign(theme, { lcd: lcdColour, ink: ink(lcdColour) === "#ffffff" ? "#f4f6ef" : "#1f3020" });
  return theme;
}
