"use client";

import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Terrain } from "./terrain";

// Exploded view: every layer is its own thin sheet of Seoul, stacked in the air.
// The sheets fly apart when the view opens. Hover a sheet to lift it, click it to open that layer.

export type Sheet = { key: string; label: string; group: string; colors: Float32Array };

const STEP = 3; // use every 3rd cell (300 m) so a dozen sheets stay light
const GAP = 1.4; // distance between two sheets
const RELIEF = 1.2; // how much of the real height each sheet keeps

function SheetMesh({ terrain, sheet, index, count, hovered, onHover, onPick }: {
  terrain: Terrain; sheet: Sheet; index: number; count: number; hovered: boolean;
  onHover: (k: string | null) => void; onPick: (k: string) => void;
}) {
  const { cols, rows, cellMeters, height } = terrain;
  const nc = Math.floor((cols - 1) / STEP) + 1, nr = Math.floor((rows - 1) / STEP) + 1;
  const w = (cols * cellMeters) / 1000, d = (rows * cellMeters) / 1000;

  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(w, d, nc - 1, nr - 1);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
      pos.setY(r * nc + c, (Math.max(0, height[r * STEP * cols + c * STEP]) / 1000) * RELIEF);
    }
    g.computeVertexNormals();
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(nc * nr * 3), 3));
    return g;
  }, [w, d, nc, nr, cols, height]);

  useEffect(() => {
    const attr = geometry.attributes.color as THREE.BufferAttribute;
    for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
      const i = (r * STEP * cols + c * STEP) * 3;
      attr.setXYZ(r * nc + c, sheet.colors[i], sheet.colors[i + 1], sheet.colors[i + 2]);
    }
    attr.needsUpdate = true;
  }, [geometry, sheet.colors, nc, nr, cols]);

  // Fly apart: each sheet eases towards its place in the stack; the hovered one lifts a little more.
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!group.current) return;
    const target = (index - (count - 1) / 2) * GAP + (hovered ? 0.6 : 0);
    group.current.position.y += (target - group.current.position.y) * 0.08;
  });

  return (
    <group ref={group}>
      <mesh
        geometry={geometry}
        onPointerOver={(e) => { e.stopPropagation(); onHover(sheet.key); }}
        onPointerOut={() => onHover(null)}
        onClick={(e) => { e.stopPropagation(); onPick(sheet.key); }}
      >
        <meshLambertMaterial vertexColors transparent opacity={hovered ? 1 : 0.88} side={THREE.DoubleSide} />
      </mesh>
      {/* a thin frame so each sheet reads as a card */}
      <lineSegments position={[0, 0.01, 0]}>
        <edgesGeometry args={[new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2)]} />
        <lineBasicMaterial color={hovered ? "#ffffff" : "#5a6270"} />
      </lineSegments>
    </group>
  );
}

export function Exploded({ terrain, sheets, onPick, onHoverChange }: {
  terrain: Terrain; sheets: Sheet[]; onPick: (key: string) => void; onHoverChange: (key: string | null) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  // Step back and to the side so the whole stack is in view.
  const camera = useThree((st) => st.camera);
  useEffect(() => {
    camera.position.set(-34, 16, 38);
    camera.lookAt(0, 0, 0);
  }, [camera]);
  const hover = (k: string | null) => { setHovered(k); onHoverChange(k); };
  return (
    <>
      <ambientLight intensity={0.7} />
      <directionalLight position={[-10, 30, 15]} intensity={1.2} />
      {sheets.map((s, k) => (
        <SheetMesh key={s.key} terrain={terrain} sheet={s} index={k} count={sheets.length}
          hovered={hovered === s.key} onHover={hover} onPick={onPick} />
      ))}
      <OrbitControls makeDefault target={[0, 0, 0]} />
    </>
  );
}
