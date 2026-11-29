// 3D view (from feat/case-brain-ops): three is the exact build 3d-force-graph imports, so labels and graph
      // share one Three.js instance
      import ForceGraph3D from "https://cdn.jsdelivr.net/npm/3d-force-graph@1.80.2/+esm";
      import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.186.1/+esm";
      window.ForceGraph3D = ForceGraph3D;
      window.makeLabel = (text, color, height) => {
        const c = document.createElement("canvas");
        const ctx = c.getContext("2d");
        const font = "600 44px system-ui, sans-serif";
        ctx.font = font;
        c.width = Math.ceil(ctx.measureText(text).width) + 16;
        c.height = 60;
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.textBaseline = "middle";
        ctx.fillText(text, 8, 30);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }),
        );
        sprite.scale.set((height * c.width) / c.height, height, 1);
        return sprite;
      };
      window.dispatchEvent(new Event("graph3d-ready"));
    