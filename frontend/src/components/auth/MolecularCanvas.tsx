'use client'

import { type MouseEvent, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'

type AtomElement = 'C' | 'N' | 'O' | 'S' | 'F'

interface AtomNode {
  id: string
  x: number
  y: number
  element: AtomElement
  label?: string
  /** 是否在杂原子旁显示微妙呼吸光晕 */
  highlight?: boolean
}

interface BondEdge {
  from: string
  to: string
  order: 1 | 2
  /** 双键偏置方向：指向对应环中心以实现化学标准内偏双键；缺省则居中对称（如 C=O / S=O） */
  ringCenter?: [number, number]
}

interface MoleculeSpec {
  id: string
  nameZh: string
  nameEn: string
  atoms: AtomNode[]
  bonds: BondEdge[]
  /** 沿真实化学键流动的蓝/红电子脉冲路径（用原子 ID 序列定义） */
  bluePulsePath: string[]
  redPulsePath: string[]
}

const MOLECULES: MoleculeSpec[] = [
  {
    id: 'omeprazole',
    nameZh: '奥美拉唑',
    nameEn: 'Omeprazole',
    atoms: [
      // 苯并咪唑左侧苯环（中心 180.9, 242.8）
      { id: 'c3a', x: 220.7, y: 219.8, element: 'C' },
      { id: 'c4', x: 180.9, y: 196.8, element: 'C' },
      { id: 'c5', x: 140.9, y: 219.8, element: 'C' },
      { id: 'c6', x: 140.9, y: 265.8, element: 'C' },
      { id: 'c7', x: 180.9, y: 288.8, element: 'C' },
      { id: 'c7a', x: 220.7, y: 265.8, element: 'C' },
      // 5-甲氧基
      { id: 'o1', x: 101.2, y: 196.8, element: 'O', label: 'O', highlight: true },
      { id: 'me1', x: 101.2, y: 154.4, element: 'C' },
      // 咪唑环（中心 252.3, 242.8）
      { id: 'n1', x: 264.4, y: 205.6, element: 'N', label: 'NH', highlight: true },
      { id: 'n3', x: 264.4, y: 279.9, element: 'N', label: 'N', highlight: true },
      { id: 'c2', x: 291.4, y: 242.8, element: 'C' },
      // 手性亚砜连接桥
      { id: 's', x: 339.6, y: 242.8, element: 'S', label: 'S', highlight: true },
      { id: 'o_s', x: 339.6, y: 199.1, element: 'O', label: 'O', highlight: true },
      { id: 'ch2', x: 381.1, y: 266.6, element: 'C' },
      // 4-甲氧基-3,5-二甲基吡啶环（中心 462.3, 219.8）
      { id: 'p_c2', x: 422.5, y: 242.8, element: 'C' },
      { id: 'p_c3', x: 422.5, y: 196.8, element: 'C' },
      { id: 'p_c4', x: 462.2, y: 173.8, element: 'C' },
      { id: 'p_c5', x: 502.1, y: 196.8, element: 'C' },
      { id: 'p_c6', x: 502.1, y: 242.8, element: 'C' },
      { id: 'p_n1', x: 462.2, y: 265.8, element: 'N', label: 'N', highlight: true },
      // 吡啶取代基
      { id: 'p_me3', x: 385.8, y: 175.6, element: 'C' },
      { id: 'p_o4', x: 462.2, y: 131.4, element: 'O', label: 'O', highlight: true },
      { id: 'p_me4', x: 497.4, y: 111.2, element: 'C' },
      { id: 'p_me5', x: 538.9, y: 175.6, element: 'C' },
    ],
    bonds: [
      // 苯环
      { from: 'c3a', to: 'c4', order: 1 },
      { from: 'c4', to: 'c5', order: 2, ringCenter: [180.9, 242.8] },
      { from: 'c5', to: 'c6', order: 1 },
      { from: 'c6', to: 'c7', order: 2, ringCenter: [180.9, 242.8] },
      { from: 'c7', to: 'c7a', order: 1 },
      { from: 'c7a', to: 'c3a', order: 2, ringCenter: [180.9, 242.8] },
      // 5-甲氧基
      { from: 'c5', to: 'o1', order: 1 },
      { from: 'o1', to: 'me1', order: 1 },
      // 咪唑环
      { from: 'c3a', to: 'n1', order: 1 },
      { from: 'n1', to: 'c2', order: 1 },
      { from: 'c2', to: 'n3', order: 2, ringCenter: [252.3, 242.8] },
      { from: 'n3', to: 'c7a', order: 1 },
      // 亚砜桥
      { from: 'c2', to: 's', order: 1 },
      { from: 's', to: 'o_s', order: 2 },
      { from: 's', to: 'ch2', order: 1 },
      { from: 'ch2', to: 'p_c2', order: 1 },
      // 吡啶环
      { from: 'p_c2', to: 'p_c3', order: 2, ringCenter: [462.3, 219.8] },
      { from: 'p_c3', to: 'p_c4', order: 1 },
      { from: 'p_c4', to: 'p_c5', order: 2, ringCenter: [462.3, 219.8] },
      { from: 'p_c5', to: 'p_c6', order: 1 },
      { from: 'p_c6', to: 'p_n1', order: 2, ringCenter: [462.3, 219.8] },
      { from: 'p_n1', to: 'p_c2', order: 1 },
      // 吡啶取代基
      { from: 'p_c3', to: 'p_me3', order: 1 },
      { from: 'p_c4', to: 'p_o4', order: 1 },
      { from: 'p_o4', to: 'p_me4', order: 1 },
      { from: 'p_c5', to: 'p_me5', order: 1 },
    ],
    bluePulsePath: ['c6', 'c5', 'c4', 'c3a', 'n1', 'c2', 's', 'ch2', 'p_c2', 'p_n1', 'p_c6', 'p_c5'],
    redPulsePath: ['me1', 'o1', 'c5', 'c6', 'c7', 'c7a', 'n3', 'c2', 's', 'o_s'],
  },
  {
    id: 'ciprofloxacin',
    nameZh: '环丙沙星',
    nameEn: 'Ciprofloxacin',
    atoms: [
      // 喹诺酮苯环（中心 303.1, 177.3）
      { id: 'c5', x: 303.1, y: 131.3, element: 'C' },
      { id: 'c4a', x: 342.9, y: 154.3, element: 'C' },
      { id: 'c8a', x: 342.9, y: 200.3, element: 'C' },
      { id: 'c8', x: 303.1, y: 223.3, element: 'C' },
      { id: 'c7', x: 263.2, y: 200.3, element: 'C' },
      { id: 'c6', x: 263.2, y: 154.3, element: 'C' },
      // 吡啶酮环（中心 382.8, 177.3）
      { id: 'c4', x: 382.8, y: 131.3, element: 'C' },
      { id: 'c3', x: 422.6, y: 154.3, element: 'C' },
      { id: 'c2', x: 422.6, y: 200.3, element: 'C' },
      { id: 'n1', x: 382.8, y: 223.3, element: 'N', label: 'N', highlight: true },
      // 氟、羰基、羧基
      { id: 'f6', x: 225.5, y: 132.6, element: 'F', label: 'F', highlight: true },
      { id: 'o4', x: 382.8, y: 87.6, element: 'O', label: 'O', highlight: true },
      { id: 'c_carb', x: 460.4, y: 132.6, element: 'C' },
      { id: 'o_c1', x: 460.4, y: 90.2, element: 'O', label: 'O', highlight: true },
      { id: 'oh_c2', x: 497.1, y: 153.8, element: 'O', label: 'OH', highlight: true },
      // 环丙基
      { id: 'cp1', x: 382.8, y: 265.6, element: 'C' },
      { id: 'cp2', x: 404.0, y: 302.4, element: 'C' },
      { id: 'cp3', x: 361.6, y: 302.4, element: 'C' },
      // 哌嗪环
      { id: 'pip_n1', x: 222.7, y: 223.8, element: 'N', label: 'N', highlight: true },
      { id: 'pip_c2', x: 182.9, y: 200.8, element: 'C' },
      { id: 'pip_c3', x: 143.0, y: 223.8, element: 'C' },
      { id: 'pip_n4', x: 143.0, y: 269.9, element: 'N', label: 'HN', highlight: true },
      { id: 'pip_c5', x: 182.9, y: 292.9, element: 'C' },
      { id: 'pip_c6', x: 222.7, y: 269.9, element: 'C' },
    ],
    bonds: [
      // 苯环
      { from: 'c5', to: 'c6', order: 2, ringCenter: [303.1, 177.3] },
      { from: 'c6', to: 'c7', order: 1 },
      { from: 'c7', to: 'c8', order: 2, ringCenter: [303.1, 177.3] },
      { from: 'c8', to: 'c8a', order: 1 },
      { from: 'c8a', to: 'c4a', order: 2, ringCenter: [303.1, 177.3] },
      { from: 'c4a', to: 'c5', order: 1 },
      // 吡啶酮环
      { from: 'c4a', to: 'c4', order: 1 },
      { from: 'c4', to: 'c3', order: 1 },
      { from: 'c3', to: 'c2', order: 2, ringCenter: [382.8, 177.3] },
      { from: 'c2', to: 'n1', order: 1 },
      { from: 'n1', to: 'c8a', order: 1 },
      // 取代基
      { from: 'c6', to: 'f6', order: 1 },
      { from: 'c4', to: 'o4', order: 2 },
      { from: 'c3', to: 'c_carb', order: 1 },
      { from: 'c_carb', to: 'o_c1', order: 2 },
      { from: 'c_carb', to: 'oh_c2', order: 1 },
      // 环丙基
      { from: 'n1', to: 'cp1', order: 1 },
      { from: 'cp1', to: 'cp2', order: 1 },
      { from: 'cp2', to: 'cp3', order: 1 },
      { from: 'cp3', to: 'cp1', order: 1 },
      // 哌嗪环
      { from: 'c7', to: 'pip_n1', order: 1 },
      { from: 'pip_n1', to: 'pip_c2', order: 1 },
      { from: 'pip_c2', to: 'pip_c3', order: 1 },
      { from: 'pip_c3', to: 'pip_n4', order: 1 },
      { from: 'pip_n4', to: 'pip_c5', order: 1 },
      { from: 'pip_c5', to: 'pip_c6', order: 1 },
      { from: 'pip_c6', to: 'pip_n1', order: 1 },
    ],
    bluePulsePath: ['pip_n4', 'pip_c3', 'pip_c2', 'pip_n1', 'c7', 'c8', 'c8a', 'n1', 'cp1', 'cp2', 'cp3', 'cp1'],
    redPulsePath: ['f6', 'c6', 'c5', 'c4a', 'c4', 'c3', 'c_carb', 'oh_c2'],
  },
  {
    id: 'cefalexin',
    nameZh: '头孢氨苄',
    nameEn: 'Cefalexin',
    atoms: [
      // 左侧苯环（中心 157.1, 185.3）
      { id: 'ph1', x: 196.9, y: 162.3, element: 'C' },
      { id: 'ph2', x: 157.1, y: 139.3, element: 'C' },
      { id: 'ph3', x: 117.2, y: 162.3, element: 'C' },
      { id: 'ph4', x: 117.2, y: 208.3, element: 'C' },
      { id: 'ph5', x: 157.1, y: 231.3, element: 'C' },
      { id: 'ph6', x: 196.9, y: 208.3, element: 'C' },
      // 苯甘氨酰侧链
      { id: 'c_ch', x: 237.5, y: 138.8, element: 'C' },
      { id: 'nh2', x: 237.5, y: 95.6, element: 'N', label: 'NH₂', highlight: true },
      { id: 'c_am', x: 278.1, y: 162.3, element: 'C' },
      { id: 'o_am', x: 278.1, y: 205.5, element: 'O', label: 'O', highlight: true },
      { id: 'nh_am', x: 318.7, y: 138.8, element: 'N', label: 'NH', highlight: true },
      // β-内酰胺四元环
      { id: 'c7', x: 359.3, y: 162.3, element: 'C' },
      { id: 'c8', x: 359.3, y: 208.3, element: 'C' },
      { id: 'o8', x: 328.4, y: 239.2, element: 'O', label: 'O', highlight: true },
      { id: 'c6', x: 405.3, y: 162.3, element: 'C' },
      { id: 'n5', x: 405.3, y: 208.3, element: 'N', label: 'N', highlight: true },
      // 二氢噻嗪六元环（中心 445.1, 185.3）
      { id: 's1', x: 445.1, y: 139.3, element: 'S', label: 'S', highlight: true },
      { id: 'c2', x: 485.0, y: 162.3, element: 'C' },
      { id: 'c3', x: 485.0, y: 208.3, element: 'C' },
      { id: 'c4', x: 445.1, y: 231.3, element: 'C' },
      // 甲基与羧基
      { id: 'me3', x: 522.8, y: 230.1, element: 'C' },
      { id: 'c_carb', x: 445.1, y: 273.6, element: 'C' },
      { id: 'o_c1', x: 409.2, y: 294.4, element: 'O', label: 'O', highlight: true },
      { id: 'oh_c2', x: 481.0, y: 294.4, element: 'O', label: 'OH', highlight: true },
    ],
    bonds: [
      // 苯环
      { from: 'ph1', to: 'ph2', order: 2, ringCenter: [157.1, 185.3] },
      { from: 'ph2', to: 'ph3', order: 1 },
      { from: 'ph3', to: 'ph4', order: 2, ringCenter: [157.1, 185.3] },
      { from: 'ph4', to: 'ph5', order: 1 },
      { from: 'ph5', to: 'ph6', order: 2, ringCenter: [157.1, 185.3] },
      { from: 'ph6', to: 'ph1', order: 1 },
      // 酰胺侧链
      { from: 'ph1', to: 'c_ch', order: 1 },
      { from: 'c_ch', to: 'nh2', order: 1 },
      { from: 'c_ch', to: 'c_am', order: 1 },
      { from: 'c_am', to: 'o_am', order: 2 },
      { from: 'c_am', to: 'nh_am', order: 1 },
      { from: 'nh_am', to: 'c7', order: 1 },
      // β-内酰胺环
      { from: 'c7', to: 'c6', order: 1 },
      { from: 'c6', to: 'n5', order: 1 },
      { from: 'n5', to: 'c8', order: 1 },
      { from: 'c8', to: 'c7', order: 1 },
      { from: 'c8', to: 'o8', order: 2 },
      // 二氢噻嗪环
      { from: 'c6', to: 's1', order: 1 },
      { from: 's1', to: 'c2', order: 1 },
      { from: 'c2', to: 'c3', order: 1 },
      { from: 'c3', to: 'c4', order: 2, ringCenter: [445.1, 185.3] },
      { from: 'c4', to: 'n5', order: 1 },
      // 取代基
      { from: 'c3', to: 'me3', order: 1 },
      { from: 'c4', to: 'c_carb', order: 1 },
      { from: 'c_carb', to: 'o_c1', order: 2 },
      { from: 'c_carb', to: 'oh_c2', order: 1 },
    ],
    bluePulsePath: ['ph4', 'ph3', 'ph2', 'ph1', 'c_ch', 'c_am', 'nh_am', 'c7', 'c6', 's1', 'c2', 'c3'],
    redPulsePath: ['o_am', 'c_am', 'nh_am', 'c7', 'c8', 'n5', 'c4', 'c_carb', 'oh_c2'],
  },
]

const FLOATING_MOTIFS = [
  { text: 'C₆H₆', x: 54, y: 58, delay: '0s', duration: '15s' },
  { text: 'R–NH₂', x: 540, y: 66, delay: '-4s', duration: '18s' },
  { text: 'S=O', x: 64, y: 344, delay: '-7s', duration: '16s' },
  { text: '–COOH', x: 534, y: 340, delay: '-11s', duration: '19s' },
] as const

const CYCLE_DURATION_MS = 7500

const ATOM_THEME: Record<AtomElement, { fill: string; glow: string; ring: string }> = {
  C: { fill: '#E6F1FF', glow: 'rgba(94, 176, 248, 0.25)', ring: 'rgba(255, 255, 255, 0.45)' },
  N: { fill: '#7CC8FF', glow: 'rgba(59, 155, 245, 0.42)', ring: 'rgba(124, 200, 255, 0.55)' },
  O: { fill: '#FF707C', glow: 'rgba(242, 92, 104, 0.42)', ring: 'rgba(255, 112, 124, 0.55)' },
  S: { fill: '#FFD26A', glow: 'rgba(255, 210, 106, 0.38)', ring: 'rgba(255, 210, 106, 0.52)' },
  F: { fill: '#67E8F9', glow: 'rgba(103, 232, 249, 0.36)', ring: 'rgba(103, 232, 249, 0.52)' },
}

function subscribeReducedMotion(callback: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const mql = window.matchMedia('(prefers-reduced-motion: reduce)')
  mql.addEventListener('change', callback)
  return () => mql.removeEventListener('change', callback)
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function getReducedMotionServerSnapshot(): boolean {
  return false
}

/** 裁切化学键端点，避免线条穿过杂原子字符 */
function trimSegment(
  a: AtomNode,
  b: AtomNode,
): { x1: number; y1: number; x2: number; y2: number; dx: number; dy: number; len: number } {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const padA = a.label ? (a.label.length > 2 ? 17 : 13.5) : 0
  const padB = b.label ? (b.label.length > 2 ? 17 : 13.5) : 0
  return {
    x1: a.x + ux * padA,
    y1: a.y + uy * padA,
    x2: b.x - ux * padB,
    y2: b.y - uy * padB,
    dx,
    dy,
    len,
  }
}

/** 计算单/双键渲染线段（芳香环双键向环心内偏并微缩，末端双键居中对称） */
function buildBondLines(
  bond: BondEdge,
  atomMap: Map<string, AtomNode>,
): Array<{ x1: number; y1: number; x2: number; y2: number }> {
  const a = atomMap.get(bond.from)
  const b = atomMap.get(bond.to)
  if (!a || !b) return []

  const seg = trimSegment(a, b)
  if (bond.order === 1) {
    return [{ x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2 }]
  }

  // 单位法向量
  let nx = -seg.dy / seg.len
  let ny = seg.dx / seg.len

  if (bond.ringCenter) {
    const midX = (a.x + b.x) / 2
    const midY = (a.y + b.y) / 2
    const toCenterX = bond.ringCenter[0] - midX
    const toCenterY = bond.ringCenter[1] - midY
    if (nx * toCenterX + ny * toCenterY < 0) {
      nx = -nx
      ny = -ny
    }
    const offset = 5.4
    const inset = 0.13
    const ix1 = seg.x1 + (seg.x2 - seg.x1) * inset + nx * offset
    const iy1 = seg.y1 + (seg.y2 - seg.y1) * inset + ny * offset
    const ix2 = seg.x2 - (seg.x2 - seg.x1) * inset + nx * offset
    const iy2 = seg.y2 - (seg.y2 - seg.y1) * inset + ny * offset
    return [
      { x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2 },
      { x1: ix1, y1: iy1, x2: ix2, y2: iy2 },
    ]
  }

  // 末端双键（如 C=O、S=O）：双线对称分布
  const halfGap = 3.1
  return [
    {
      x1: seg.x1 + nx * halfGap,
      y1: seg.y1 + ny * halfGap,
      x2: seg.x2 + nx * halfGap,
      y2: seg.y2 + ny * halfGap,
    },
    {
      x1: seg.x1 - nx * halfGap,
      y1: seg.y1 - ny * halfGap,
      x2: seg.x2 - nx * halfGap,
      y2: seg.y2 - ny * halfGap,
    },
  ]
}

function buildSvgPolylinePath(ids: string[], atomMap: Map<string, AtomNode>): string {
  const pts: string[] = []
  for (const id of ids) {
    const atom = atomMap.get(id)
    if (!atom) continue
    pts.push(`${pts.length === 0 ? 'M' : 'L'} ${atom.x} ${atom.y}`)
  }
  return pts.join(' ')
}

/**
 * 登录页左侧分子化学式动态画布。
 * 以真实原料药小分子键线式为主视觉，结合蓝/红共轭电子流光、杂原子脉冲高亮与多分子平滑轮换。
 */
export default function MolecularCanvas() {
  const uid = useId().replace(/:/g, '')
  const [activeIndex, setActiveIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)

  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  )

  useEffect(() => {
    if (paused || reducedMotion) return
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % MOLECULES.length)
    }, CYCLE_DURATION_MS)
    return () => window.clearInterval(timer)
  }, [paused, reducedMotion])

  const molecule = MOLECULES[activeIndex]
  const atomMap = new Map(molecule.atoms.map((atom) => [atom.id, atom]))
  const bluePath = buildSvgPolylinePath(molecule.bluePulsePath, atomMap)
  const redPath = buildSvgPolylinePath(molecule.redPulsePath, atomMap)

  const handleMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    if (reducedMotion || !stageRef.current) return
    const rect = stageRef.current.getBoundingClientRect()
    const nx = ((event.clientX - rect.left) / rect.width - 0.5) * 2
    const ny = ((event.clientY - rect.top) / rect.height - 0.5) * 2
    stageRef.current.style.setProperty('--io-mol-px', `${(nx * 7).toFixed(2)}px`)
    stageRef.current.style.setProperty('--io-mol-py', `${(ny * 5).toFixed(2)}px`)
  }

  const handleMouseLeave = () => {
    setPaused(false)
    if (!stageRef.current) return
    stageRef.current.style.setProperty('--io-mol-px', '0px')
    stageRef.current.style.setProperty('--io-mol-py', '0px')
  }

  const bondGradientId = `ioMolBondGrad-${uid}`
  const blueGlowId = `ioMolBlueGlow-${uid}`
  const redGlowId = `ioMolRedGlow-${uid}`

  return (
    <div
      ref={stageRef}
      className="io-mol-stage relative z-10 my-2 flex flex-1 flex-col items-center justify-center select-none"
      onMouseEnter={() => setPaused(true)}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      {/* 主分子化学式矢量视口 */}
      <div className="io-mol-parallax relative flex w-full max-w-[640px] items-center justify-center">
        <svg
          role="img"
          aria-label={`${molecule.nameZh}（${molecule.nameEn}）分子结构式`}
          viewBox="0 0 640 390"
          className="h-[min(50vh,410px)] w-full max-w-[640px] overflow-visible"
          fill="none"
        >
          <defs>
            <linearGradient id={bondGradientId} x1="90" y1="80" x2="550" y2="310" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#9ED2FF" stopOpacity="0.88" />
              <stop offset="52%" stopColor="#FFFFFF" stopOpacity="0.78" />
              <stop offset="100%" stopColor="#FF9CA4" stopOpacity="0.86" />
            </linearGradient>

            <filter id={blueGlowId} x="-35%" y="-35%" width="170%" height="170%">
              <feGaussianBlur stdDeviation="3.4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            <filter id={redGlowId} x="-35%" y="-35%" width="170%" height="170%">
              <feGaussianBlur stdDeviation="3.4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* 实验室微刻度背景框线（极克制低透明度，增强精密分析仪质感） */}
          <g aria-hidden="true" opacity="0.22">
            <circle
              cx="320"
              cy="195"
              r="168"
              stroke="rgba(255,255,255,0.45)"
              strokeWidth="0.9"
              strokeDasharray="3 9"
              className="io-mol-orbit-slow"
            />
            <circle cx="320" cy="195" r="120" stroke="rgba(255,255,255,0.22)" strokeWidth="0.8" />
            <line x1="68" y1="195" x2="94" y2="195" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
            <line x1="546" y1="195" x2="572" y2="195" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
            <line x1="320" y1="22" x2="320" y2="40" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
            <line x1="320" y1="350" x2="320" y2="368" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
          </g>

          {/* 角落低透明度漂浮官能团水印 */}
          <g aria-hidden="true">
            {FLOATING_MOTIFS.map((motif) => (
              <text
                key={motif.text}
                x={motif.x}
                y={motif.y}
                fill="rgba(219, 238, 255, 0.22)"
                fontSize="12"
                fontWeight="500"
                letterSpacing="0.06em"
                className="io-mol-motif mono-code"
                style={{
                  animationDelay: motif.delay,
                  animationDuration: motif.duration,
                }}
              >
                {motif.text}
              </text>
            ))}
          </g>

          {/* 分子主体（切换时通过 key 触发整套流畅描边入场） */}
          <g key={molecule.id} className="io-mol-float">
            {/* 1. 标准化学键骨架（逐段平滑绘制入场） */}
            <g strokeLinecap="round">
              {molecule.bonds.map((bond, bondIdx) => {
                const segments = buildBondLines(bond, atomMap)
                return segments.map((seg, segIdx) => (
                  <line
                    key={`${bond.from}-${bond.to}-${segIdx}`}
                    x1={seg.x1}
                    y1={seg.y1}
                    x2={seg.x2}
                    y2={seg.y2}
                    pathLength={100}
                    stroke={`url(#${bondGradientId})`}
                    strokeWidth={segIdx === 0 ? 2.15 : 1.75}
                    strokeDasharray="100"
                    className="io-mol-bond-draw"
                    style={{
                      animationDelay: `${Math.min(bondIdx * 22, 460)}ms`,
                    }}
                  />
                ))
              })}
            </g>

            {/* 2. 沿真实化学键传导的蓝/红电子流光脉冲 */}
            <path
              d={bluePath}
              pathLength={100}
              stroke="#68C0FF"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              filter={`url(#${blueGlowId})`}
              className="io-mol-pulse-blue"
            />
            <path
              d={redPath}
              pathLength={100}
              stroke="#FF5C6B"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              filter={`url(#${redGlowId})`}
              className="io-mol-pulse-red"
            />

            {/* 3. 碳骨架微节点 + 杂原子高光标注 */}
            {molecule.atoms.map((atom, idx) => {
              const palette = ATOM_THEME[atom.element]
              if (!atom.label) {
                return (
                  <circle
                    key={atom.id}
                    cx={atom.x}
                    cy={atom.y}
                    r="2.1"
                    fill="rgba(226, 240, 255, 0.56)"
                    className="io-mol-atom-enter"
                    style={{ animationDelay: `${Math.min(idx * 18, 380)}ms` }}
                  />
                )
              }

              const labelLen = atom.label.length
              const badgeRadius = labelLen > 2 ? 13.5 : labelLen === 2 ? 12 : 10.5
              const fontSize = labelLen > 2 ? '10.5' : labelLen === 2 ? '11.8' : '13.5'

              return (
                <g
                  key={atom.id}
                  className="io-mol-atom-enter"
                  style={{ animationDelay: `${Math.min(idx * 22 + 120, 520)}ms` }}
                >
                  {atom.highlight && (
                    <circle
                      cx={atom.x}
                      cy={atom.y}
                      r={badgeRadius + 4.5}
                      fill={palette.glow}
                      className={idx % 2 === 0 ? 'io-login-node-pulse' : 'io-login-node-pulse-delay'}
                    />
                  )}
                  <circle
                    cx={atom.x}
                    cy={atom.y}
                    r={badgeRadius}
                    fill="rgba(7, 29, 59, 0.78)"
                    stroke={palette.ring}
                    strokeWidth="1.05"
                  />
                  <text
                    x={atom.x}
                    y={atom.y + 0.5}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={palette.fill}
                    fontSize={fontSize}
                    fontWeight="700"
                    className="mono-code"
                  >
                    {atom.label}
                  </text>
                </g>
              )
            })}
          </g>
        </svg>
      </div>

      {/* 轻量分子切换指示条 */}
      <div className="mt-2 flex items-center gap-2" role="tablist" aria-label="切换展示分子结构式">
        {MOLECULES.map((item, idx) => {
          const isActive = idx === activeIndex
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={`查看${item.nameZh}分子式`}
              onClick={() => setActiveIndex(idx)}
              className={`group relative h-1.5 cursor-pointer overflow-hidden rounded-full transition-all duration-300 ${
                isActive ? 'w-11 bg-[var(--bg-surface)]/25' : 'w-2.5 bg-[var(--bg-surface)]/25 hover:bg-[var(--bg-surface)]/45'
              }`}
            >
              {isActive && (
                <span
                  key={`${item.id}-${paused ? 'paused' : 'play'}`}
                  className={`io-mol-progress block h-full rounded-full bg-gradient-to-r from-[#60B8FF] to-[#FF5A68] ${
                    paused || reducedMotion ? 'io-mol-progress-paused' : ''
                  }`}
                />
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
