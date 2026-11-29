import * as THREE from 'three';

export interface ProceduralTextureSet {
  plasterMap: THREE.CanvasTexture;
  plasterRoughness: THREE.CanvasTexture;
  parquetMap: THREE.CanvasTexture;
  courtyardMap: THREE.CanvasTexture;
  courtyardBump: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

function seededNoise(x: number, y: number, seed = 42): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function createProceduralTextures(maxAnisotropy = 4): ProceduralTextureSet {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  // 1. Warm architectural maquette plaster / matte cardstock
  const plasterCanvas = document.createElement('canvas');
  plasterCanvas.width = 256;
  plasterCanvas.height = 256;
  const pCtx = plasterCanvas.getContext('2d')!;
  pCtx.fillStyle = '#f2ede4';
  pCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    for (let x = 0; x < 256; x += 2) {
      const n = seededNoise(x, y, 17);
      const v = Math.round(237 + (n - 0.5) * 14);
      pCtx.fillStyle = `rgb(${v}, ${v - 4}, ${v - 11})`;
      pCtx.fillRect(x, y, 2, 2);
    }
  }
  // Subtle ashlar horizontal joint lines for Altbau architectural scale
  pCtx.strokeStyle = 'rgba(180, 168, 152, 0.22)';
  pCtx.lineWidth = 1;
  for (let y = 32; y < 256; y += 32) {
    pCtx.beginPath();
    pCtx.moveTo(0, y + 0.5);
    pCtx.lineTo(256, y + 0.5);
    pCtx.stroke();
  }
  const plasterMap = new THREE.CanvasTexture(plasterCanvas);
  plasterMap.colorSpace = THREE.SRGBColorSpace;
  plasterMap.wrapS = plasterMap.wrapT = THREE.RepeatWrapping;
  plasterMap.repeat.set(2, 2);
  plasterMap.anisotropy = aniso;

  // Plaster roughness map (linear data)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 128;
  roughCanvas.height = 128;
  const rCtx = roughCanvas.getContext('2d')!;
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const v = Math.round(200 + seededNoise(x, y, 91) * 42);
      rCtx.fillStyle = `rgb(${v},${v},${v})`;
      rCtx.fillRect(x, y, 2, 2);
    }
  }
  const plasterRoughness = new THREE.CanvasTexture(roughCanvas);
  plasterRoughness.wrapS = plasterRoughness.wrapT = THREE.RepeatWrapping;
  plasterRoughness.repeat.set(3, 3);

  // 2. Warm Berlin oak parquet floor for cutaway interiors
  const parquetCanvas = document.createElement('canvas');
  parquetCanvas.width = 256;
  parquetCanvas.height = 256;
  const wCtx = parquetCanvas.getContext('2d')!;
  wCtx.fillStyle = '#cfa97c';
  wCtx.fillRect(0, 0, 256, 256);
  const plankH = 16;
  const plankW = 64;
  for (let row = 0; row < 16; row++) {
    const offset = (row % 2) * (plankW / 2);
    for (let col = -1; col < 5; col++) {
      const x = col * plankW + offset;
      const y = row * plankH;
      const n = seededNoise(col + 3, row + 7, 55);
      const r = Math.round(198 + n * 24);
      const g = Math.round(160 + n * 20);
      const b = Math.round(115 + n * 16);
      wCtx.fillStyle = `rgb(${r},${g},${b})`;
      wCtx.fillRect(x + 1, y + 1, plankW - 2, plankH - 2);
    }
  }
  const parquetMap = new THREE.CanvasTexture(parquetCanvas);
  parquetMap.colorSpace = THREE.SRGBColorSpace;
  parquetMap.wrapS = parquetMap.wrapT = THREE.RepeatWrapping;
  parquetMap.repeat.set(2.5, 2.5);
  parquetMap.anisotropy = aniso;

  // 3. Berlin cobblestone / sandstone courtyard pavers
  const courtCanvas = document.createElement('canvas');
  courtCanvas.width = 256;
  courtCanvas.height = 256;
  const cCtx = courtCanvas.getContext('2d')!;
  cCtx.fillStyle = '#a8a296';
  cCtx.fillRect(0, 0, 256, 256);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#383838';
  bCtx.fillRect(0, 0, 256, 256);

  const step = 16;
  for (let row = 0; row < 16; row++) {
    const shift = (row % 2) * 8;
    for (let col = -1; col < 17; col++) {
      const x = col * step + shift;
      const y = row * step;
      const n = seededNoise(col + 9, row + 5, 13);
      const shade = Math.round(162 + n * 34);
      cCtx.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade - 10})`;
      cCtx.fillRect(x + 1.5, y + 1.5, step - 3, step - 3);

      const bVal = Math.round(170 + n * 60);
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.fillRect(x + 1.5, y + 1.5, step - 3, step - 3);
    }
  }

  const courtyardMap = new THREE.CanvasTexture(courtCanvas);
  courtyardMap.colorSpace = THREE.SRGBColorSpace;
  courtyardMap.wrapS = courtyardMap.wrapT = THREE.RepeatWrapping;
  courtyardMap.repeat.set(5, 5);
  courtyardMap.anisotropy = aniso;

  const courtyardBump = new THREE.CanvasTexture(bumpCanvas);
  courtyardBump.wrapS = courtyardBump.wrapT = THREE.RepeatWrapping;
  courtyardBump.repeat.set(5, 5);

  // 4. Radial soft contact shadow disc
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d')!;
  const grad = sCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(10, 11, 16, 0.58)');
  grad.addColorStop(0.55, 'rgba(10, 11, 16, 0.24)');
  grad.addColorStop(1, 'rgba(10, 11, 16, 0.0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);

  return {
    plasterMap,
    plasterRoughness,
    parquetMap,
    courtyardMap,
    courtyardBump,
    contactShadowMap,
    dispose: () => {
      plasterMap.dispose();
      plasterRoughness.dispose();
      parquetMap.dispose();
      courtyardMap.dispose();
      courtyardBump.dispose();
      contactShadowMap.dispose();
    },
  };
}
