"use client";

import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { MODERN_LANDMARKS, type District, type Landmark } from "./modern";
import { latLonToCell, type Terrain } from "./terrain";

export const EXAGGERATE = 4; // heights drawn 4× taller so the shapes read
const KM = 1000;

export type Spot = { name: string; col: number; row: number; score: number };

// What is drawn on the map. Each one has a checkbox in the panel.
export type Show = {
  water: boolean; // 득수: rivers and the Han, blue
  top: boolean; // 명당 TOP 10: gold pillars
  traditional: boolean; // 전통 명당: white cones
  guBorders: boolean; // 구 borders: cyan lines + names
  dongBorders: boolean; // 동 borders: thin white lines
  streets: boolean; // OpenStreetMap streets
  satellite?: boolean; // 브이월드 satellite photo (shown instead of the streets)
  landmarks: boolean; // modern buildings
  deals: boolean; // live apartment sales: magenta bars
};

// Score 0–1 → colour: dark ground → green → yellow → red (명당). Same stops as the legend.
export const COLOR_STOPS = [
  [0.0, 0.12, 0.13, 0.16],
  [0.35, 0.2, 0.35, 0.3],
  [0.6, 0.85, 0.8, 0.3],
  [0.8, 0.95, 0.45, 0.15],
  [1.0, 0.85, 0.1, 0.1],
];
export function colorFor(v: number, out: THREE.Color) {
  for (let k = 1; k < COLOR_STOPS.length; k++) {
    if (v <= COLOR_STOPS[k][0] || k === COLOR_STOPS.length - 1) {
      const [a, ...ca] = COLOR_STOPS[k - 1];
      const [b, ...cb] = COLOR_STOPS[k];
      const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
      return out.setRGB(ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t);
    }
  }
  return out;
}

// One colour per cell for a 0–1 layer (scaled to its own maximum). Water is blue when shown.
export function paint(values: Float32Array, isWater: Uint8Array, showWater = true) {
  let max = 0;
  for (let i = 0; i < values.length; i++) if (!isWater[i]) max = Math.max(max, values[i]);
  const out = new Float32Array(values.length * 3);
  const c = new THREE.Color();
  for (let i = 0; i < values.length; i++) {
    if (isWater[i] && showWater) c.setRGB(0.2, 0.42, 0.7);
    else colorFor(isWater[i] ? 0 : values[i] / (max || 1), c);
    out.set([c.r, c.g, c.b], i * 3);
  }
  return out;
}

// 풍수 vs 현대 in one colour: each score is ranked against all land (0–1), then
//   both high → gold, 풍수 only → green, 현대 only → magenta, both low → dark.
export const COMPARE_KEY = [
  { label: "둘 다 명당", color: "#ffcc33" },
  { label: "풍수만 명당", color: "#33cc77" },
  { label: "현대만 명당", color: "#e040a0" },
  { label: "둘 다 아님", color: "#22262e" },
];
export function rankOf(values: Float32Array, isWater: Uint8Array) {
  const idx = Array.from(values.keys()).filter((i) => !isWater[i]).sort((a, b) => values[a] - values[b]);
  const r = new Float32Array(values.length);
  idx.forEach((i, k) => (r[i] = k / (idx.length - 1 || 1)));
  return r;
}
export function paintCompare(a: Float32Array, b: Float32Array, isWater: Uint8Array, showWater = true) {
  const ra = rankOf(a, isWater), rb = rankOf(b, isWater);
  const [both, onlyA, onlyB, none] = COMPARE_KEY.map((k) => new THREE.Color(k.color));
  const out = new Float32Array(a.length * 3);
  const c = new THREE.Color(), top = new THREE.Color();
  for (let i = 0; i < a.length; i++) {
    if (isWater[i]) {
      c.setRGB(showWater ? 0.2 : 0.13, showWater ? 0.42 : 0.15, showWater ? 0.7 : 0.18);
    } else {
      const x = ra[i], y = rb[i];
      // bilinear mix of the four corner colours
      c.copy(none).lerp(onlyA, x);
      top.copy(onlyB).lerp(both, x);
      c.lerp(top, y);
    }
    out.set([c.r, c.g, c.b], i * 3);
  }
  return out;
}

// A text label that always faces the camera: text drawn on a canvas, shown as a sprite.
export function Label({ text, position, size = 0.6, color = "#fff", bg = "rgba(0,0,0,0.55)" }: {
  text: string; position: THREE.Vector3 | [number, number, number]; size?: number; color?: string; bg?: string;
}) {
  const { texture, aspect } = useMemo(() => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    const font = "600 48px system-ui, sans-serif";
    ctx.font = font;
    canvas.width = Math.ceil(ctx.measureText(text).width) + 40;
    canvas.height = 72;
    ctx.font = font;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, 18);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.fillText(text, 20, canvas.height / 2 + 2);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return { texture: tex, aspect: canvas.width / canvas.height };
  }, [text, color, bg]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <sprite position={position} scale={[size * aspect, size, 1]} renderOrder={10}>
      <spriteMaterial map={texture} depthTest={false} transparent />
    </sprite>
  );
}

// A glowing pillar of light over a top 명당 spot.
function Beacon({ position, rank }: { position: THREE.Vector3; rank: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const tall = rank === 1 ? 3 : 2;
  useFrame(({ clock }) => {
    if (ref.current) (ref.current.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.25 * Math.sin(clock.elapsedTime * 3 + rank);
  });
  return (
    <group position={position}>
      <mesh ref={ref} position={[0, tall / 2, 0]}>
        <cylinderGeometry args={[0.06, 0.14, tall, 16, 1, true]} />
        <meshBasicMaterial color="#ffd54a" transparent opacity={0.6} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={[0.25, 0.4, 32]} />
        <meshBasicMaterial color="#ffd54a" transparent opacity={0.8} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

// One apartment sale. Height: price per m² (3,000만원/m² ≈ 0.8 units).
function DealBar({ position, perM2, fresh, onClick }: {
  position: THREE.Vector3; perM2: number; fresh: boolean; onClick: () => void;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const h = Math.max(0.03, (perM2 / 3000) * 0.8);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const m = ref.current.material as THREE.MeshBasicMaterial;
    m.opacity = fresh ? 0.6 + 0.4 * Math.sin(clock.elapsedTime * 6) : 0.85;
  });
  return (
    <mesh ref={ref} position={[position.x, position.y + h / 2, position.z]}
      onClick={(e) => { e.stopPropagation(); onClick(); }}>
      <boxGeometry args={[0.035, h, 0.035]} />
      <meshBasicMaterial color={fresh ? "#ffffff" : "#e040a0"} transparent />
    </mesh>
  );
}

// One modern building, made of simple shapes at its real height.
function Building({ b, base }: { b: Landmark; base: THREE.Vector3 }) {
  const h = (b.height / KM) * EXAGGERATE;
  const w = ((b.size / KM) * 2); // footprints drawn 2× wider so they can be seen
  const mat = <meshStandardMaterial color={b.color} emissive={b.color} emissiveIntensity={0.25} metalness={0.3} roughness={0.4} />;
  return (
    <group position={base}>
      {b.kind === "tower" && (
        <mesh position={[0, h / 2, 0]}><cylinderGeometry args={[w * 0.08, w / 2, h, 4]} />{mat}</mesh>
      )}
      {b.kind === "needle" && (
        <>
          <mesh position={[0, h / 2, 0]}><cylinderGeometry args={[w * 0.15, w * 0.3, h, 12]} />{mat}</mesh>
          <mesh position={[0, h * 0.7, 0]}><cylinderGeometry args={[w * 0.9, w * 0.6, h * 0.1, 16]} />{mat}</mesh>
        </>
      )}
      {b.kind === "box" && (
        <mesh position={[0, h / 2, 0]}><boxGeometry args={[w, h, w * 0.6]} />{mat}</mesh>
      )}
      {b.kind === "twin" && (
        <>
          <mesh position={[-w * 0.5, h / 2, 0]}><boxGeometry args={[w * 0.6, h, w * 0.6]} />{mat}</mesh>
          <mesh position={[w * 0.5, h * 0.42, 0]}><boxGeometry args={[w * 0.6, h * 0.84, w * 0.6]} />{mat}</mesh>
        </>
      )}
      {b.kind === "blob" && (
        <mesh position={[0, h / 2, 0]} scale={[w / 2, Math.max(h, 0.08), w / 3.5]}><sphereGeometry args={[1, 24, 12]} />{mat}</mesh>
      )}
      {b.kind === "stadium" && (
        <mesh position={[0, Math.max(h, 0.1) / 2, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[w / 2.4, w / 9, 8, 32]} />{mat}
        </mesh>
      )}
    </group>
  );
}

export function Scene({
  terrain, colors, isWater, deals, newDeals, onPickDeal, traditional, topSpots, picked, pickedLabel, onPick, onPickPlace,
  show, mapOpacity, streetMap, districts, dongs, districtLabels,
}: {
  terrain: Terrain;
  colors: Float32Array; // r, g, b per cell (from paint or paintCompare)
  isWater: Uint8Array;
  deals: { col: number; row: number; perM2: number; label: string }[]; // live apartment sales
  newDeals: Set<number>; // indexes of deals that arrived in the last refresh
  onPickDeal: (k: number) => void;
  traditional: Spot[];
  topSpots: Spot[];
  picked: { col: number; row: number } | null;
  pickedLabel: string | null;
  onPick: (col: number, row: number) => void;
  onPickPlace: (name: string, col: number, row: number) => void;
  show: Show;
  mapOpacity: number;
  streetMap: { canvas: HTMLCanvasElement; uv: Float32Array } | null;
  districts: District[];
  dongs: District[];
  districtLabels: Spot[];
}) {
  const { cols, rows, cellMeters, height } = terrain;
  // Back to the usual view (after the exploded view moved the camera).
  const camera = useThree((st) => st.camera);
  useEffect(() => {
    camera.position.set(0, 22, 28);
    camera.lookAt(0, 0, 0);
  }, [camera]);
  const widthKm = (cols * cellMeters) / KM;
  const depthKm = (rows * cellMeters) / KM;

  // Grid cell → world point on the ground (lifted a bit).
  const cellPoint = (col: number, row: number, lift = 0) => {
    const c = Math.min(cols - 1, Math.max(0, col)), r = Math.min(rows - 1, Math.max(0, row));
    return new THREE.Vector3(
      (c / (cols - 1) - 0.5) * widthKm,
      (Math.max(0, height[r * cols + c]) / KM) * EXAGGERATE + lift,
      (r / (rows - 1) - 0.5) * depthKm,
    );
  };
  const latLonPoint = (lat: number, lon: number, lift = 0) => {
    const { col, row } = latLonToCell(terrain, lat, lon);
    return cellPoint(col, row, lift);
  };

  // The ground: one vertex per grid cell, lifted by its real height.
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(widthKm, depthKm, cols - 1, rows - 1);
    g.rotateX(-Math.PI / 2); // row 0 (north) ends up at -z, away from the camera
    const pos = g.attributes.position;
    for (let i = 0; i < cols * rows; i++) pos.setY(i, (Math.max(0, height[i]) / KM) * EXAGGERATE);
    g.computeVertexNormals();
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(cols * rows * 3), 3));
    return g;
  }, [cols, rows, widthKm, depthKm, height]);

  // The same ground, with the street map's texture coordinates, for the modern overlay.
  const mapGeometry = useMemo(() => {
    if (!streetMap) return null;
    const g = geometry.clone();
    g.setAttribute("uv", new THREE.BufferAttribute(streetMap.uv, 2));
    return g;
  }, [geometry, streetMap]);
  const mapTexture = useMemo(() => {
    if (!streetMap) return null;
    const tex = new THREE.CanvasTexture(streetMap.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }, [streetMap]);

  // Recolour when the layer or the weights change.
  useEffect(() => {
    const attr = geometry.attributes.color as THREE.BufferAttribute;
    (attr.array as Float32Array).set(colors);
    attr.needsUpdate = true;
  }, [geometry, colors]);

  // District borders as lines draped over the ground.
  const makeLines = (areas: District[], color: string, opacity: number) =>
    areas.map((d) => {
      const pts = d.ring.map(([lon, lat]) => latLonPoint(lat, lon, 0.04));
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity }),
      );
      return { name: d.code, line };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const borderLines = useMemo(() => makeLines(districts, "#7fe8ff", 0.85), [districts, terrain]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const dongLines = useMemo(() => makeLines(dongs, "#ffffff", 0.22), [dongs, terrain]);

  // Clicking a building or a cone picks that place by name.
  const pickPlace = (name: string, lat: number, lon: number) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    const { col, row } = latLonToCell(terrain, lat, lon);
    onPickPlace(name, col, row);
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    const col = Math.round((e.point.x / widthKm + 0.5) * (cols - 1));
    const row = Math.round((e.point.z / depthKm + 0.5) * (rows - 1));
    onPick(col, row);
  };

  return (
    <>
      <ambientLight intensity={0.55} />
      <directionalLight position={[-10, 20, 15]} intensity={1.6} />

      <mesh geometry={geometry} onClick={handleClick}>
        <meshLambertMaterial vertexColors />
      </mesh>

      {/* Top 명당 spots: pillars of light with their rank and score. */}
      {show.top && topSpots.map((s, k) => (
        <group key={`top-${k}`}>
          <Beacon position={cellPoint(s.col, s.row)} rank={k + 1} />
          <Label
            text={`${k + 1}위 · ${Math.round(s.score * 100)}점`}
            position={cellPoint(s.col, s.row, k === 0 ? 3.4 : 2.4)}
            size={k === 0 ? 0.7 : 0.5}
            color="#ffd54a"
          />
        </group>
      ))}

      {/* Traditional 명당 (palaces, royal tombs): white cones. */}
      {show.traditional && traditional.map((m) => (
        <group key={m.name} onClick={(e) => { e.stopPropagation(); onPickPlace(m.name, m.col, m.row); }}>
          <mesh position={cellPoint(m.col, m.row, 0.3)}>
            <coneGeometry args={[0.12, 0.5, 12]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
          <Label text={`${m.name} ${Math.round(m.score * 100)}`} position={cellPoint(m.col, m.row, 0.9)} size={0.38} />
        </group>
      ))}

      {/* Modern Seoul: street map, district borders and names, landmark buildings. */}
      {show.streets && mapGeometry && mapTexture && (
        <mesh geometry={mapGeometry} raycast={() => null} renderOrder={1}>
          <meshBasicMaterial
            map={mapTexture}
            transparent
            opacity={mapOpacity}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-2}
            blending={THREE.NormalBlending}
          />
        </mesh>
      )}
      {show.dongBorders && dongLines.map((b) => <primitive key={b.name} object={b.line} />)}
      {show.guBorders && borderLines.map((b) => <primitive key={b.name} object={b.line} />)}
      {show.guBorders &&
        districtLabels.map((d) => (
          <Label
            key={d.name}
            text={`${d.name} ${Math.round(d.score * 100)}`}
            position={cellPoint(d.col, d.row, 0.6)}
            size={0.42}
            color="#7fe8ff"
          />
        ))}
      {show.landmarks &&
        MODERN_LANDMARKS.map((b) => (
          <group key={b.name} onClick={pickPlace(b.name, b.lat, b.lon)}>
            <Building b={b} base={latLonPoint(b.lat, b.lon)} />
            <Label
              text={b.name}
              position={latLonPoint(b.lat, b.lon, (b.height / KM) * EXAGGERATE + 0.35)}
              size={0.34}
              bg="rgba(20,40,70,0.7)"
            />
          </group>
        ))}

      {picked && (
        <>
          <mesh position={cellPoint(picked.col, picked.row, 0.4)}>
            <sphereGeometry args={[0.16, 16, 16]} />
            <meshBasicMaterial color="#00e5ff" />
          </mesh>
          {pickedLabel && (
            <Label
              text={pickedLabel}
              position={cellPoint(picked.col, picked.row, 1.1)}
              size={0.8}
              color="#00e5ff"
            />
          )}
        </>
      )}

      {/* Live apartment sales: a bar per sale, taller = more expensive per m². New ones pulse. */}
      {show.deals &&
        deals.map((d, k) => (
          <DealBar key={k} position={cellPoint(d.col, d.row)} perM2={d.perM2} fresh={newDeals.has(k)}
            onClick={() => onPickDeal(k)} />
        ))}

      <OrbitControls makeDefault maxPolarAngle={Math.PI / 2.2} />
    </>
  );
}
